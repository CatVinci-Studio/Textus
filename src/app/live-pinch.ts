import { firstBelow } from "../engine/scroll/anchor";
import { ownerOf } from "../engine/scroll/scroll-owner";
import { MIN_ZOOM, quietZoom } from "../engine/zoom/tab-zoom";
import { rectsPerCssPx } from "../engine/zoom/zoomed-rects";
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
 * Measured by e2e/webkit/live-pinch.run.ts in WKWebView: a frame's own
 * work is the restyle of every top-level block under the zoom (hidden
 * ones too) plus the layout of the window - about 11 ms at 100k
 * characters, 22-25 at 700k, 34-41 at 1.8M on an M-series Mac. Over
 * FRAME_BUDGET_MS twice running (the first frame, which applies the
 * window, not counted) the rest of the pinch is the compositor preview
 * (zoom-preview.ts) drawn over the page as laid out then, landing the
 * same way, by the fingers' character.
 */

/** A frame's own work past this, twice running, is too slow to go on. */
const FRAME_BUDGET_MS = 12;
/** Screens kept above and below the fingers at the zoom the window was
 *  set for; zoomed out past it, the window is set again, this much wider
 *  than the zoom needs, so it is set again seldom. */
const SCREENS = 1;
const WIDER = 1.5;

export interface LivePinch {
  tab: HTMLElement;
  /** The zoom laid out now. */
  zoom: number;
  /** Lays the page out at `zoom` and holds the fingers' character: false
   *  once two frames in a row went over the budget (the caller lands
   *  here and goes on with the preview). */
  to(zoom: number): boolean;
  /** The pinch over: the rule and padding gone, `land` sets the zoom it
   *  lands at, the page held by the same anchor in one write. */
  end(land: () => void): void;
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
  const keep = (screens: number) => keepWindow(tab, column, band, screens, pad);
  // The least zoom the kept blocks fill the screen at.
  let reach = base;
  keep(1);
  const frames: number[] = [];
  // Development and bench builds: the frames, for the WebKit runner.
  if (import.meta.env.DEV)
    (window as unknown as { __livePinch?: unknown }).__livePinch = {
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
      if (zoom < reach) {
        const wider = (base / zoom) * WIDER;
        keep(wider);
        reach = base / wider;
      }
      setZoom(zoom);
      owner.holdNow(anchor);
      const spent = performance.now() - started;
      frames.push(spent);
      // The first frame lays the page out under the window's rule for the
      // first time (every block it hides let go of): once, not a pace.
      if (frames.length > 1) slow = spent > FRAME_BUDGET_MS ? slow + 1 : 0;
      if (slow >= 2 && import.meta.env.DEV)
        (
          window as unknown as { __livePinch: { fellBack: boolean } }
        ).__livePinch.fellBack = true;
      return slow < 2;
    },
    end(land) {
      drop(column, was);
      endHold();
      owner.change("zoom", land, anchor);
      quiet();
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
  /** The first block of the band, and its blocks' tops and bottoms. */
  from: number;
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
  const tops: number[] = [];
  const bottoms: number[] = [];
  for (let i = from; i <= to; i++) {
    const rect = children[i]!.getBoundingClientRect();
    tops.push(rect.top);
    bottoms.push(rect.bottom);
  }
  return {
    top: box.top,
    height: box.height,
    from,
    tops,
    bottoms,
    first: children[0]!.getBoundingClientRect().top,
    last: children[count - 1]!.getBoundingClientRect().bottom,
    count,
    scale: rectsPerCssPx(blocks),
  };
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
): void {
  const reach = band.height * SCREENS * screens;
  const { tops, bottoms, from, count, scale } = band;
  const firstIn = bottoms.findIndex((b) => b >= band.top - reach);
  const lastIn = bottoms.findIndex((b) => b >= band.top + band.height + reach);
  const first = from + Math.max(0, firstIn);
  const last = from + (lastIn < 0 ? bottoms.length - 1 : lastIn);
  const above = (tops[first - from]! - band.first) / scale;
  const below = (band.last - bottoms[last - from]!) / scale;
  sheet ??= document.head.appendChild(document.createElement("style"));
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
}

function drop(column: HTMLElement, was: { top: string; bottom: string }) {
  if (sheet) sheet.textContent = "";
  column.style.paddingTop = was.top;
  column.style.paddingBottom = was.bottom;
}
