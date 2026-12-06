import type { ScrollPlace } from "../document/last-places";
import { blockAnchor, type Anchor } from "../engine/scroll/anchor";
import type { ScrollOwner } from "../engine/scroll/scroll-owner";
import { PENDING_ATTR, PLACEHOLDER_CLASS } from "./lazy/lazy-rules";
import { zoomAround } from "../engine/zoom/zoomed-rects";

/**
 * A document's reading place on the page: the block at the scroller's top
 * and how far into it, kept with its caret (last-places.ts) and handed to
 * a tab's next editor - scrollTop moves with the window's width and zoom.
 * The scroll owner holds it as an anchor while the page is shown; this is
 * its form to keep.
 */

const isWidget = (el: Element) => el.classList.contains("ProseMirror-widget");

/** A block about to change as it is drawn: a placeholder, or one with a
 *  view still waiting. Never the reading anchor. */
export const drawingChanges = (el: Element) =>
  el.classList.contains(PLACEHOLDER_CLASS) ||
  el.hasAttribute(PENDING_ATTR) ||
  !!el.querySelector(`[${PENDING_ATTR}]`);

/** The document's blocks, as the editor draws them - not the widgets
 *  between them. */
function blocks(root: Element): Element[] {
  return [...root.children].filter((el) => !isWidget(el));
}

/** The place an anchor the owner held stands for; null for none, or for
 *  one not at a block. */
export function placeOf(anchor: Anchor | null): ScrollPlace | null {
  if (anchor?.kind === "top") return { block: 0, into: 0 };
  if (anchor?.kind !== "block" || !anchor.el.isConnected) return null;
  const block = blocks(anchor.parent).indexOf(anchor.el);
  if (block < 0) return null;
  // Above the scroller's top (below it, a block's start is negative), in
  // the text's own px: the same at any zoom it comes back at.
  const drawn = anchor.share * anchor.height - anchor.line;
  return { block, into: Math.round(drawn / zoomAround(anchor.parent)) };
}

/** The anchor for `place` in `root`, the editor's blocks, inside the
 *  scroller `scroller`: its block's top `into` above the scroller's top.
 *  Null while the document hasn't that many blocks (still being drawn). */
function placeAnchor(
  scroller: HTMLElement,
  root: Element,
  place: ScrollPlace,
): Anchor | null {
  const el = blocks(root)[place.block];
  if (!el) return null;
  const top = scroller.getBoundingClientRect().top;
  const anchor = blockAnchor(el, root, top, top);
  if (anchor.kind !== "block") return anchor;
  // `into` px of the text's own from the block's top, drawn at its zoom
  // now, sits at the scroller's top.
  const into = place.into * zoomAround(root);
  const share = anchor.height > 0 ? into / anchor.height : 0;
  return { ...anchor, share };
}

/** Goes to `place` through `owner`; false while it can't yet. */
export function goToPlace(
  owner: ScrollOwner,
  root: Element,
  place: ScrollPlace,
): boolean {
  const anchor = placeAnchor(owner.scroller, root, place);
  if (!anchor) return false;
  owner.hold(anchor);
  return true;
}
