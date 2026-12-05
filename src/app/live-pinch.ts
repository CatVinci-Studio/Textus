import { firstBelow } from "../engine/scroll/anchor";
import { ownerOf } from "../engine/scroll/scroll-owner";
import { MIN_ZOOM, quietZoom } from "../engine/zoom/tab-zoom";
import { rectsPerCssPx } from "../engine/zoom/zoomed-rects";
import { PINCH_LAYOUT_MS } from "../utils/timing";
import {
  heldBlock,
  heldLimits,
  heldPlace,
  heldRule,
  holdColumn,
  type HeldBox,
  type Measured,
} from "./pinch-column";
import { pinchPicture, type Look } from "./pinch-picture";
import { zoomAnchor } from "./zoom-hold";
import { codeBlockMaxTold } from "../plugins/views/block-height-limit";

/**
 * A pinch laid out live: the real zoom, the text reflowed at it, the
 * character under the fingers held there by the page's scroll owner.
 * Laying a long document out again every frame is what made a live zoom
 * too slow (a restyle of every element under the zoomed column): only the
 * blocks within a few screens of the fingers are kept, the rest hidden by
 * one `:nth-child` rule with their room as the column's padding, in its
 * own units so it scales as they would. The column is held at the zoom
 * the pinch began at and the kept blocks zoomed one by one, those a zoom
 * only makes bigger held at their size (pinch-column.ts). ProseMirror's
 * DOM isn't touched: the selection, the caret and the blocks are as they
 * were when the rule goes, at the landing.
 *
 * Every frame follows the fingers; a layout comes whenever one fits. A
 * frame lays the page out at the fingers' zoom and measures what that
 * took: within PINCH_LAYOUT_MS, the next frame does too; past it, the
 * frames after it draw the column as last laid out, scaled on the
 * compositor (pinch-picture.ts), until they have paid the layout's
 * overrun back - then a layout at the zoom of the moment replaces the
 * picture, held by the fingers' character as every layout is. A screen
 * too heavy for every frame is laid out every other one or so; nothing
 * gives the layout up for the rest of the pinch.
 *
 * Measured by bench/webkit/live-pinch.run.ts in WKWebView on an M-series
 * Mac: a layout is the window's, 6-11 ms on any screen of a long mixed
 * document (it was 11 ms at 100k characters, 22-25 at 700k, 34-41 at
 * 1.8M with the column zoomed whole; 13-18 with formulas and tables on
 * screen while the column's width was told mid-pinch and formulas were
 * laid out again), so nearly every frame is laid out.
 */

/** Screens kept above and below the fingers at the zoom the window was
 *  set for; zoomed out past it, the window is set again, this much wider
 *  than the zoom needs, so it is set again seldom. */
const SCREENS = 0.5;
const WIDER = 1.5;

export interface LivePinch {
  tab: HTMLElement;
  /** The zoom the fingers asked for last. */
  zoom: number;
  /** This frame at `zoom`: laid out (true), or, while the last layout's
   *  overrun is paid back, drawn as a picture of it (false: the caller
   *  asks for another frame, which lays it out). */
  to(zoom: number): boolean;
  /** The pinch over: in the page's next frame (`now`: at once) the rule
   *  and padding gone, `land` sets the zoom it lands at, the page held by
   *  the same anchor in one write. */
  end(land: () => void, now?: boolean): void;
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
  const frame = scroller?.querySelector<HTMLElement>(".editor-content");
  const column = frame?.querySelector<HTMLElement>(".milkdown");
  const blocks = column?.querySelector<HTMLElement>(".ProseMirror");
  if (!scroller || !owner || !frame || !column || !blocks?.children.length)
    return null;
  const anchor = zoomAnchor(scroller, column, x, y);
  if (!anchor) return null;
  const endHold = owner.begin();
  const quiet = quietZoom();
  const was = {
    top: column.style.paddingTop,
    bottom: column.style.paddingBottom,
  };
  const band = measureBand(scroller, column, blocks, base);
  const style = getComputedStyle(column);
  const pad = {
    top: parseFloat(style.paddingTop) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
  };
  const picture = pinchPicture(frame, y);
  const start = picture.at(base);
  let laid: Look = start;
  const held = holdColumn(column, base, start.room / base);
  let screens = 1;
  const keep = (wide: number) => {
    screens = wide;
    const [first, last] = keepWindow(tab, column, band, screens, pad);
    held.keep(blocks, first, last, band);
  };
  // Blocks made anew mid-pinch (AI writing streamed in, a block drawn for
  // an edit): the window is by place among the children, so it is found
  // again by its blocks, read before the frame's zoom.
  const edits = new MutationObserver(() => {});
  edits.observe(blocks, { childList: true });
  // The least zoom the kept blocks fill the screen at.
  let reach = base;
  keep(1);
  // Each layout's own work, ms, and the frames drawn as a picture.
  const frames: number[] = [];
  const shown = { frames, pictures: 0 };
  // Development and bench builds: what the frames did, for the runner.
  if (import.meta.env.DEV) window.__livePinch = shown;
  // A layout's work past its share of a frame, still to be paid back by
  // frames drawn without one.
  let owed = 0;
  const layOut = (zoom: number) => {
    if (edits.takeRecords().length) {
      reindex(band, blocks);
      keep(screens);
    }
    if (zoom < reach) {
      const wider = (base / zoom) * WIDER;
      keep(wider);
      reach = base / wider;
    }
    // Read before anything is written: the stand is laid out on its own.
    laid = picture.at(zoom);
    picture.clear();
    held.zoom(
      zoom,
      laid.drawn / zoom / (start.drawn / base),
      laid.drawn / start.drawn,
      laid.room / base,
    );
    setZoom(zoom);
    owner.holdNow(anchor);
  };
  const pinch: LivePinch = {
    tab,
    zoom: base,
    to(zoom) {
      pinch.zoom = zoom;
      if (owed > 0) {
        owed -= PINCH_LAYOUT_MS;
        picture.draw(laid, picture.at(zoom));
        shown.pictures++;
        return false;
      }
      const started = performance.now();
      layOut(zoom);
      const spent = performance.now() - started;
      frames.push(spent);
      owed = spent - PINCH_LAYOUT_MS;
      return true;
    },
    end(land, now = false) {
      edits.disconnect();
      const mutate = () => {
        picture.remove();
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
interface Band extends Measured {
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
  column: HTMLElement,
  blocks: HTMLElement,
  base: number,
): Band {
  const box = scroller.getBoundingClientRect();
  const children = blocks.children;
  const count = children.length;
  const most = box.height * (base / MIN_ZOOM) * WIDER;
  const from = firstBelow(children, box.top - most);
  const to = Math.min(count - 1, firstBelow(children, box.bottom + most));
  const scale = rectsPerCssPx(blocks);
  const els: Element[] = [];
  const tops: number[] = [];
  const bottoms: number[] = [];
  const sizes = new Map<Element, number>();
  const held = new Map<Element, HeldBox>();
  const maxDrawing = codeBlockMaxTold();
  // Both read as the engine reports a zoomed element's: their ratio is.
  const em = parseFloat(getComputedStyle(column).fontSize);
  // Where the text starts across and how wide it is, the blocks' room.
  const room = blocks.getBoundingClientRect();
  const roomStyle = getComputedStyle(blocks);
  const textLeft = room.left / scale + (parseFloat(roomStyle.paddingLeft) || 0);
  const textWidth =
    room.width / scale -
    (parseFloat(roomStyle.paddingLeft) || 0) -
    (parseFloat(roomStyle.paddingRight) || 0);
  for (let i = from; i <= to; i++) {
    const el = children[i]!;
    const rect = el.getBoundingClientRect();
    els.push(el);
    tops.push(rect.top);
    bottoms.push(rect.bottom);
    const style = getComputedStyle(el);
    sizes.set(el, parseFloat(style.fontSize) / em || 1);
    if (!heldBlock(el)) continue;
    held.set(el, {
      ...heldLimits(el, rect.height / scale, base, maxDrawing),
      width: rect.width / scale,
      height: rect.height / scale,
      marginTop: parseFloat(style.marginTop) || 0,
      marginBottom: parseFloat(style.marginBottom) || 0,
      ...heldPlace(rect.left / scale - textLeft, rect.width / scale, textWidth),
    });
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
    scale,
    sizes,
    held,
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
 *  (its own), in its own units: it scales with the zoom as they would;
 *  the kept ones of `band.held` held at their box. */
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
  const hide = "display: none !important;";
  const rules: [string | false, string][] = [
    [first > 0 && `:nth-child(-n+${first})`, hide],
    [last < count - 1 && `:nth-child(n+${last + 2})`, hide],
  ];
  // The kept blocks held at their size: set with the window, so a frame
  // changes no rule (a rule's change restyles the whole page).
  const children = column.querySelector(".ProseMirror")?.children ?? [];
  for (let i = first; i <= last; i++) {
    const box = band.held.get(children[i]!);
    if (box) rules.push([`:nth-child(${i + 1})`, heldRule(box)]);
  }
  sheet.textContent = rules
    .filter(([rule]) => rule)
    .map(
      ([rule, body]) =>
        `[data-tab-id="${id}"] .editor-scroll .ProseMirror > ${rule} { ${body} }`,
    )
    .join("\n");
  column.style.paddingTop = `${pad.top + (first > 0 ? above : 0)}px`;
  column.style.paddingBottom = `${pad.bottom + (last < count - 1 ? below : 0)}px`;
  return [first, last];
}

function drop(column: HTMLElement, was: { top: string; bottom: string }) {
  if (sheet) sheet.textContent = "";
  column.style.paddingTop = was.top;
  column.style.paddingBottom = was.bottom;
}
