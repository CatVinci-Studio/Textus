import { rectsPerCssPx, zoomedRectScale } from "../zoom/zoomed-rects";
import { slideLeft } from "../motion/flip";

/**
 * What a scroller holds still through a change (scroll-owner.ts): one
 * thing on screen and the line it is drawn at, in px from the scroller's
 * top. Never a distance to scroll by: the owner reads where the anchor is
 * now and writes the one scroll position that puts it back, so a second
 * reason for the same movement finds nothing left to do.
 */
export type Anchor =
  /** A character, `share` of its height down at `line`: text that
   *  rewraps keeps its own line, and a zoom grows it about the point held
   *  (the fingers'). */
  | { kind: "text"; range: Range; share: number; line: number }
  /** A block, `share` of its height down at `line` (more than 1 below its
   *  end: a point under the last block). `index` finds the block that
   *  stands in its place when it is drawn anew (a placeholder swapped). */
  | {
      kind: "block";
      el: Element;
      parent: Element;
      index: number;
      share: number;
      height: number;
      line: number;
    }
  /** At the very top: stays there. */
  | { kind: "top" };

/** Where an element's box is drawn: boxes inside the document's zoom on
 *  an engine that reports them as laid out are scaled (zoomed-rects.ts).
 *  At its laid-out place, a slide still running on it (blocks making room
 *  for an accepted change) taken off: an anchor taken mid-slide and read
 *  again after it would read the rest of the slide as a move. */
function drawnBox(el: Element): { top: number; height: number } {
  const box = el.getBoundingClientRect();
  const { dy } = slideLeft(el);
  const top = dy ? box.top - dy * rectsPerCssPx(el) : box.top;
  const scale = zoomedRectScale(el);
  return { top: top * scale, height: box.height * scale };
}

/** `el`'s own scale down the page and where it grows from (px from its
 *  top), when it is drawn scaled: 1 and 0 otherwise. */
function ownScale(el: Element): { scale: number; origin: number } {
  const style = getComputedStyle(el);
  const matrix = /^matrix\(([^)]+)\)$/.exec(style.transform);
  const scale = matrix ? Number(matrix[1]!.split(",")[3]) : 1;
  if (!(scale > 0) || scale === 1) return { scale: 1, origin: 0 };
  return {
    scale,
    origin: parseFloat(style.transformOrigin.split(" ")[1] ?? "") || 0,
  };
}

/** The box an anchor holds `el` by: the room it takes in the page. A
 *  block drawn scaled in room grown to match (a drawing held through a
 *  live pinch, pinch-column.ts) reads as its room scaled once more: the
 *  scale is taken off, or the point held in it slides away as it grows. */
function anchorBox(el: Element): { top: number; height: number } {
  const box = drawnBox(el);
  const { scale, origin } = ownScale(el);
  if (scale === 1) return box;
  const px = rectsPerCssPx(el) * zoomedRectScale(el);
  return {
    top: box.top - origin * (1 - scale) * px,
    height: box.height / scale,
  };
}

/** The first child of `children` whose bottom is below `y`, by binary
 *  search: their tops only grow down the document. One not shown (a
 *  diagram's hidden source) has no place, so the next shown one stands in. */
export function firstBelow(children: HTMLCollection, y: number): number {
  let low = 0;
  let high = children.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    let at = mid;
    let rect = children[at]!.getBoundingClientRect();
    while (!rect.width && !rect.height && at + 1 < high)
      rect = children[++at]!.getBoundingClientRect();
    if (!rect.width && !rect.height) high = mid;
    else if (rect.bottom * zoomedRectScale(children[at]!) < y) low = at + 1;
    else high = mid;
  }
  return low;
}

/** A block anchor for `el` (a child of `parent`) holding viewport y `at`,
 *  with `top` the scroller's top. */
export function blockAnchor(
  el: Element,
  parent: Element,
  at: number,
  top: number,
): Anchor {
  const box = anchorBox(el);
  return {
    kind: "block",
    el,
    parent,
    index: Array.prototype.indexOf.call(parent.children, el),
    share: box.height > 0 ? (at - box.top) / box.height : 0,
    height: box.height,
    line: at - top,
  };
}

/** The character of `within` drawn at viewport point (x, y), hit through
 *  any transform, as an anchor (`top` the scroller's top); null where no
 *  text is. */
export function textAnchor(
  within: Element,
  x: number,
  y: number,
  top: number,
): Anchor | null {
  const at = document.caretRangeFromPoint?.(x, y);
  const node = at?.startContainer;
  if (node?.nodeType !== Node.TEXT_NODE || !within.contains(node)) return null;
  const length = node.textContent?.length ?? 0;
  if (!length) return null;
  const from = Math.min(at!.startOffset, length - 1);
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, from + 1);
  const box = textBox(range);
  if (!box) return null;
  const share =
    box.height > 0 ? Math.min(1, Math.max(0, (y - box.top) / box.height)) : 0;
  return {
    kind: "text",
    range,
    share,
    line: box.top + share * box.height - top,
  };
}

function textBox(range: Range): { top: number; height: number } | undefined {
  const rect = range.getClientRects()[0];
  if (!rect) return undefined;
  const scale = zoomedRectScale(range.startContainer.parentElement!);
  return { top: rect.top * scale, height: rect.height * scale };
}

/** The block `held` stands for now: itself, or what took its place among
 *  its parent's children (a placeholder drawn, a view made anew) - the
 *  next one shown when that one isn't (a diagram's source hidden under
 *  its drawing); null once there is none. */
function blockNow(held: Extract<Anchor, { kind: "block" }>): Element | null {
  if (held.el.isConnected) return held.el;
  if (!held.parent.isConnected) return null;
  let el: Element | null = held.parent.children[held.index] ?? null;
  while (el && !el.getClientRects().length) el = el.nextElementSibling;
  return el;
}

/**
 * How far below where it should be `held` is drawn now (`top` the
 * scroller's top); undefined once it is gone. `rewrap`: the change
 * reflowed the text (a zoom, a new width), so a block keeps the same
 * share of its new height at its line; otherwise its top stays (a picture
 * in it that loaded grows it downward).
 */
export function anchorOffset(
  held: Anchor,
  top: number,
  rewrap: boolean,
): number | undefined {
  if (held.kind === "top") return undefined;
  if (held.kind === "text") {
    if (!held.range.startContainer.isConnected) return undefined;
    const box = textBox(held.range);
    return box && box.top + held.share * box.height - top - held.line;
  }
  const el = blockNow(held);
  if (!el) return undefined;
  const box = anchorBox(el);
  const height = rewrap ? box.height : held.height;
  return box.top + held.share * height - top - held.line;
}

/**
 * The block on screen that holds still: one drawn, below the last that is
 * about to change (`changing`), since what scrolls in fresh is at that end
 * (scrolling up, the top) - the first wholly on screen, as the reader's
 * eye is past the line the top edge cuts, which may be the one reflowing;
 * the first drawn one when nothing below is; the first on screen when none
 * is drawn yet (a screen of placeholders). Only blocks: a widget (a drawn
 * formula) may be made anew beside them.
 */
export function stillBlock(
  blocks: Element,
  box: { top: number; bottom: number },
  changing: (el: Element) => boolean,
): Element | null {
  const children = blocks.children;
  let any: Element | null = null;
  let first: Element | null = null;
  let below: Element | null = null;
  let whole: Element | null = null;
  for (let i = firstBelow(children, box.top); i < children.length; i++) {
    const el = children[i]!;
    const rect = drawnBox(el);
    if (rect.top > box.bottom) break;
    if (!rect.height) continue;
    any ??= el;
    if (changing(el)) below = whole = null;
    else if (!el.classList.contains("ProseMirror-widget")) {
      first ??= el;
      below ??= el;
      if (rect.top >= box.top) whole ??= el;
    }
  }
  return whole ?? below ?? first ?? any;
}
