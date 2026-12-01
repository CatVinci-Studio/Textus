import type { EditorView } from "@codemirror/view";
import { zoomedRectScale } from "../../engine/zoom/zoomed-rects";

/**
 * Where one side of the split view goes as the other scrolls: to the same
 * place in the document, not the same proportion of its height. A table's
 * rows are a line each in the source and a cell's height in the preview, a
 * picture or a formula is a line and a screen: proportion drifts apart by
 * every one of them above the reader. Each top-level block is a place both
 * sides know (its first line, its element); the reader's top is a block
 * and how far into it, and the other side goes as far into the same block.
 * Between two blocks the map is a straight line, so the follower moves
 * smoothly through a tall table; both sides' tops and both ends of their
 * ranges are tied, so either side at its end brings the other to its own.
 */

/** One side's places, in its own scroll px. */
export interface PaneAnchors {
  /** How many blocks both sides place. */
  count: number;
  /** The top of block `i`; null where it has no place drawn. */
  at(i: number): number | null;
  /** Where the side is scrolled to. */
  top: number;
  /** How far it scrolls. */
  max: number;
}

type Point = [from: number, to: number];

/** Block `i` as a point of the map: placed on both sides, each above the
 *  end of its range (a block in the last screen can't come to the top). */
function point(from: PaneAnchors, to: PaneAnchors, i: number): Point | null {
  const a = from.at(i);
  const b = to.at(i);
  return a !== null && b !== null && a < from.max && b < to.max ? [a, b] : null;
}

/** The last block whose top on `pane` is at or above `y`, or -1. */
function blockAt(pane: PaneAnchors, y: number): number {
  let lo = 0;
  let hi = pane.count - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    // A block without a place is read as the next one that has one.
    let at = mid;
    let top = pane.at(at);
    while (top === null && at < hi) top = pane.at(++at);
    if (top === null || top > y) hi = mid - 1;
    else {
      found = at;
      lo = at + 1;
    }
  }
  return found;
}

/** Where `to` goes for `from`'s top: through the blocks either side of it,
 *  as far into the block as `from` is into its own. */
export function followTop(from: PaneAnchors, to: PaneAnchors): number {
  const y = from.top;
  const k = blockAt(from, y);
  let below: Point = [0, 0];
  for (let i = k; i >= 0; i--) {
    const p = point(from, to, i);
    if (p) {
      below = p;
      break;
    }
  }
  // The next placed block, or the ends of both ranges once it is past one.
  let above: Point = [from.max, to.max];
  for (let i = k + 1; i < from.count; i++) {
    if (from.at(i) === null || to.at(i) === null) continue;
    above = point(from, to, i) ?? above;
    break;
  }
  const span = above[0] - below[0];
  const into = span > 0 ? Math.min(1, Math.max(0, (y - below[0]) / span)) : 0;
  const target = below[1] + into * (above[1] - below[1]);
  return Math.min(to.max, Math.max(0, target));
}

/** The source's places: each block's first line, `offsets` into its text. */
export function sourceAnchors(
  view: EditorView,
  offsets: readonly number[],
): PaneAnchors {
  const scroller = view.scrollDOM;
  // Where the text's first line is, in the scroller's own px.
  const origin =
    view.documentTop -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop;
  const end = view.state.doc.length;
  return {
    count: offsets.length,
    at: (i) => origin + view.lineBlockAt(Math.min(offsets[i]!, end)).top,
    top: scroller.scrollTop,
    max: scroller.scrollHeight - scroller.clientHeight,
  };
}

/** The preview's places: each block's element, as drawn in the zoom. */
export function previewAnchors(
  scroller: HTMLElement,
  count: number,
  element: (i: number) => Element | null,
): PaneAnchors {
  const origin = scroller.scrollTop - scroller.getBoundingClientRect().top;
  return {
    count,
    at: (i) => {
      const el = element(i);
      if (!el || !el.getClientRects().length) return null;
      return el.getBoundingClientRect().top * zoomedRectScale(el) + origin;
    },
    top: scroller.scrollTop,
    max: scroller.scrollHeight - scroller.clientHeight,
  };
}
