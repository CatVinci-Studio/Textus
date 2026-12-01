import { firstBelow } from "../engine/scroll/anchor";
import { ownerOf } from "../engine/scroll/scroll-owner";
import { MIN_ZOOM, quietZoom } from "../engine/zoom/tab-zoom";
import { rectsPerCssPx } from "../engine/zoom/zoomed-rects";
import { typeProbe } from "../editor/column-type";
import { zoomAnchor } from "./zoom-hold";

/**
 * A pinch laid out live: each frame the real zoom, the text reflowed at
 * it, the character under the fingers held there by the page's scroll
 * owner - no picture of the old layout scaled. Laying a long document out
 * again every frame is what made a live zoom too slow (a restyle of every
 * element under the zoomed column): only the blocks within a few screens
 * of the fingers are kept, the rest hidden by one `:nth-child` rule with
 * their room as the column's padding, in its own units so it scales as
 * they would. ProseMirror's DOM isn't touched: the selection, the caret
 * and the blocks are as they were when the rule goes, at the landing.
 *
 * The zoom itself never reaches the hidden blocks: WebKit restyles every
 * child of an element whose zoom or custom properties change, display:
 * none or not (about 3.6 µs a block with the app's styles: 29 ms a frame
 * at 1.8M characters). So the column is held at the zoom the pinch began
 * at (`data-live-pinch`, editor-column.css) and only the kept blocks are
 * zoomed, each by a paused animation of its own `--content-zoom` (an
 * animation, not a style attribute, which ProseMirror would read as an
 * edit; not a stylesheet, whose change restyles the whole page). Laid out
 * the same to the pixel as the column zoomed whole.
 *
 * Measured by e2e/webkit/live-pinch.run.ts in WKWebView on an M-series
 * Mac: a frame's own work is the layout of the window, about 3-6 ms at
 * any length (it was 11 ms at 100k characters, 22-25 at 700k, 34-41 at
 * 1.8M with the column zoomed whole). Over FRAME_BUDGET_MS twice running
 * (the first frame, which applies the window, not counted) the rest of
 * the pinch is the compositor preview (zoom-preview.ts) drawn over the
 * page as laid out then, landing the same way, by the fingers' character.
 */

/** A frame's own work past this, twice running, is too slow to go on. */
const FRAME_BUDGET_MS = 12;
/** Screens kept above and below the fingers at the zoom the window was
 *  set for; zoomed out past it, the window is set again, this much wider
 *  than the zoom needs, so it is set again seldom. */
const SCREENS = 0.5;
const WIDER = 1.5;

export interface LivePinch {
  tab: HTMLElement;
  /** The zoom laid out now. */
  zoom: number;
  /** Lays the page out at `zoom` and holds the fingers' character: false
   *  once two frames in a row went over the budget (the caller lands
   *  here and goes on with the preview). */
  to(zoom: number): boolean;
  /** The pinch over: in the page's next frame (`now`: at once) the rule
   *  and padding gone, `land` sets the zoom it lands at, the page held by
   *  the same anchor in one write. */
  end(land: () => void, now?: boolean): void;
  /** Each frame's own work, ms. */
  readonly frames: number[];
}

/** The element a live pinch's rule hides blocks of, by tab. */
let sheet: HTMLStyleElement | null = null;

/** Starts a live pinch on `tab`'s rendered pane about viewport point
 *  (`x`, `y`), the zoom set by `setZoom`; null where there is none (Source
 *  mode, split view: CodeMirror lays out only what shows already). */
export function startLivePinch(
  tab: HTMLElement,
  base: number,
  x: number,
  y: number,
  setZoom: (zoom: number) => void,
): LivePinch | null {
  if (tab.querySelector(".source-view, .split-view")) return null;
  const scroller = tab.querySelector<HTMLElement>(".editor-scroll");
  const owner = ownerOf(scroller);
  const column = scroller?.querySelector<HTMLElement>(".milkdown");
  const blocks = column?.querySelector<HTMLElement>(".ProseMirror");
  if (!scroller || !owner || !column || !blocks?.children.length) return null;
  const anchor = zoomAnchor(scroller, column, x, y);
  if (!anchor) return null;
  const endHold = owner.begin();
  const quiet = quietZoom();
  const was = {
    top: column.style.paddingTop,
    bottom: column.style.paddingBottom,
  };
  const band = measureBand(scroller, blocks, base);
  const style = getComputedStyle(column);
  const pad = {
    top: parseFloat(style.paddingTop) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
  };
  const held = holdColumn(column, base);
  let screens = 1;
  const keep = (wide: number) => {
    screens = wide;
    const [first, last] = keepWindow(tab, column, band, screens, pad);
    held.keep(blocks, first, last);
  };
  // Blocks made anew mid-pinch (AI writing streamed in, a block drawn for
  // an edit): the window is by place among the children, so it is found
  // again by its blocks, read before the frame's zoom.
  const edits = new MutationObserver(() => {});
  edits.observe(blocks, { childList: true });
  // The least zoom the kept blocks fill the screen at.
  let reach = base;
  keep(1);
  const frames: number[] = [];
  // Development and bench builds: the frames, for the WebKit runner.
  if (import.meta.env.DEV)
    window.__livePinch = {
      frames,
      fellBack: false,
    };
  let slow = 0;
  const pinch: LivePinch = {
    tab,
    zoom: base,
    frames,
    to(zoom) {
      const started = performance.now();
      pinch.zoom = zoom;
      // A frame that sets the window lays the page out under a new rule
      // (every block it hides or shows let go of or styled): once, not a
      // pace. The first frame is one.
      let windowSet = frames.length === 0;
      if (edits.takeRecords().length) {
        reindex(band, blocks);
        keep(screens);
        windowSet = true;
      }
      if (zoom < reach) {
        windowSet = true;
        const wider = (base / zoom) * WIDER;
        keep(wider);
        reach = base / wider;
      }
      held.zoom(zoom);
      setZoom(zoom);
      held.type();
      owner.holdNow(anchor);
      const spent = performance.now() - started;
      frames.push(spent);
      if (!windowSet) slow = spent > FRAME_BUDGET_MS ? slow + 1 : 0;
      if (slow >= 2 && window.__livePinch) window.__livePinch.fellBack = true;
      return slow < 2;
    },
    end(land, now = false) {
      edits.disconnect();
      const mutate = () => {
        held.drop();
        drop(column, was);
        land();
      };
      // A hidden window draws no next frame: landed at once, so the zoom's
      // readers (persistence, the caret, plugin frames) aren't kept quiet.
      if (now || document.hidden) {
        endHold();
        owner.change("zoom", mutate, anchor);
        quiet();
        return;
      }
      // Landed in the page's next frame, with what waits to be drawn: one
      // change, one write.
      endHold({
        anchor,
        mutate: () => {
          mutate();
          quiet();
        },
      });
    },
  };
  return pinch;
}

/** Where the blocks near the scroller are, as laid out before the pinch,
 *  as far as the least zoom can show: the window is chosen from these, so
 *  setting it again never lays the whole page out to measure it. */
interface Band {
  /** The scroller's top and height on screen. */
  top: number;
  height: number;
  /** The first block of the band, and its blocks and their tops and
   *  bottoms. */
  from: number;
  els: Element[];
  tops: number[];
  bottoms: number[];
  /** The page's first block's top and last block's bottom. */
  first: number;
  last: number;
  count: number;
  /** Drawn px per the column's own px. */
  scale: number;
}

function measureBand(
  scroller: HTMLElement,
  blocks: HTMLElement,
  base: number,
): Band {
  const box = scroller.getBoundingClientRect();
  const children = blocks.children;
  const count = children.length;
  const most = box.height * (base / MIN_ZOOM) * WIDER;
  const from = firstBelow(children, box.top - most);
  const to = Math.min(count - 1, firstBelow(children, box.bottom + most));
  const els: Element[] = [];
  const tops: number[] = [];
  const bottoms: number[] = [];
  for (let i = from; i <= to; i++) {
    const rect = children[i]!.getBoundingClientRect();
    els.push(children[i]!);
    tops.push(rect.top);
    bottoms.push(rect.bottom);
  }
  return {
    top: box.top,
    height: box.height,
    from,
    els,
    tops,
    bottoms,
    first: children[0]!.getBoundingClientRect().top,
    last: children[count - 1]!.getBoundingClientRect().bottom,
    count,
    scale: rectsPerCssPx(blocks),
  };
}

/**
 * `band` found again among `blocks`' children after some were made anew,
 * added or taken out: by its blocks still there, in order. A block new to
 * it is placed where the one before it ends (no height: it is laid out
 * live once kept, and its true room is the landing's); one gone takes its
 * room with it.
 */
function reindex(band: Band, blocks: Element): void {
  const children = blocks.children;
  const at = new Map<Element, number>();
  band.els.forEach((el, i) => at.set(el, i));
  let first = -1;
  let last = -1;
  for (let i = 0; i < children.length; i++)
    if (at.has(children[i]!)) {
      if (first < 0) first = i;
      last = i;
    }
  band.count = children.length;
  if (first < 0) {
    band.from = 0;
    band.els = [];
    band.tops = [];
    band.bottoms = [];
    return;
  }
  const els: Element[] = [];
  const tops: number[] = [];
  const bottoms: number[] = [];
  let end = band.tops[at.get(children[first]!)!]!;
  for (let i = first; i <= last; i++) {
    const el = children[i]!;
    const was = at.get(el);
    els.push(el);
    tops.push(was === undefined ? end : band.tops[was]!);
    bottoms.push(was === undefined ? end : band.bottoms[was]!);
    end = bottoms[bottoms.length - 1]!;
  }
  Object.assign(band, { from: first, els, tops, bottoms });
}

/** The blocks within `screens` screens of the scroller kept, the rest
 *  hidden by one rule, their room the column's padding on top of `pad`
 *  (its own), in its own units: it scales with the zoom as they would. */
function keepWindow(
  tab: HTMLElement,
  column: HTMLElement,
  band: Band,
  screens: number,
  pad: { top: number; bottom: number },
): [number, number] {
  const reach = band.height * SCREENS * screens;
  const { tops, bottoms, from, count, scale } = band;
  const firstIn = bottoms.findIndex((b) => b >= band.top - reach);
  const lastIn = bottoms.findIndex((b) => b >= band.top + band.height + reach);
  const first = from + Math.max(0, firstIn);
  const last = from + (lastIn < 0 ? bottoms.length - 1 : lastIn);
  const above = (tops[first - from]! - band.first) / scale;
  const below = (band.last - bottoms[last - from]!) / scale;
  if (!sheet?.isConnected)
    sheet = document.head.appendChild(document.createElement("style"));
  const id = CSS.escape(tab.dataset.tabId ?? "");
  const rules = [
    first > 0 && `:nth-child(-n+${first})`,
    last < count - 1 && `:nth-child(n+${last + 2})`,
  ].filter(Boolean);
  sheet.textContent = rules
    .map(
      (rule) =>
        `[data-tab-id="${id}"] .editor-scroll .ProseMirror > ${rule} { display: none !important; }`,
    )
    .join("\n");
  column.style.paddingTop = `${pad.top + (first > 0 ? above : 0)}px`;
  column.style.paddingBottom = `${pad.bottom + (last < count - 1 ? below : 0)}px`;
  return [first, last];
}

/** What the column's zoom derives, held at the zoom the pinch began at;
 *  the custom properties a block reads it by are carried on each one. */
const HELD = {
  "--gutter": "--pinch-gutter",
} as const;

/** `column` (`.milkdown`) held at `base` for a pinch, its kept blocks
 *  zoomed one by one: `zoom` each frame before the page's zoom is set,
 *  `type` after it (the text size the column's width gives at the new
 *  zoom, relative to the held one; 1 where a theme sets the size). */
function holdColumn(column: HTMLElement, base: number) {
  const frame = column.closest<HTMLElement>("[data-frame-column]");
  const style = getComputedStyle(frame ?? column);
  for (const [name, held] of Object.entries(HELD))
    column.style.setProperty(held, style.getPropertyValue(name));
  column.style.setProperty("--pinch-zoom", String(base));
  column.setAttribute("data-live-pinch", "");
  const themed = !!style.getPropertyValue("--doc-font-size").trim();
  const probe = themed ? null : typeProbe(column);
  const typeAt = (zoom: number) => probe?.at(zoom) ?? 0;
  const baseType = typeAt(base);
  let kept: Animation[] = [];
  let values = { "--content-zoom": String(base), "--pinch-type": "1" };
  const apply = () => {
    const frames = [values, values];
    for (const animation of kept)
      (animation.effect as KeyframeEffect).setKeyframes(frames);
  };
  const stop = () => {
    for (const animation of kept) animation.cancel();
    kept = [];
  };
  return {
    keep(blocks: HTMLElement, first: number, last: number) {
      stop();
      for (let i = first; i <= last; i++) {
        const animation = blocks.children[i]!.animate([values, values], {
          fill: "both",
          duration: 1,
          id: "live-pinch",
        });
        animation.pause();
        kept.push(animation);
      }
    },
    zoom(zoom: number) {
      values = { ...values, "--content-zoom": String(zoom) };
      apply();
    },
    type() {
      const now = typeAt(Number(values["--content-zoom"]));
      const type = baseType && now ? String(now / baseType) : "1";
      if (type === values["--pinch-type"]) return;
      values = { ...values, "--pinch-type": type };
      apply();
    },
    drop() {
      stop();
      probe?.remove();
      column.removeAttribute("data-live-pinch");
      for (const held of ["--pinch-zoom", ...Object.values(HELD)])
        column.style.removeProperty(held);
    },
  };
}

function drop(column: HTMLElement, was: { top: string; bottom: string }) {
  if (sheet) sheet.textContent = "";
  column.style.paddingTop = was.top;
  column.style.paddingBottom = was.bottom;
}
