import { STRETCHED_ATTR } from "../engine/controls/elastic-overscroll";
import { ownScroller, watchSize } from "../engine/scroll/scroll-owner";
import { drawingChanges } from "./reading-place";

/**
 * A scroller a document is drawn in - a tab's page, or Source and
 * Preview's preview - made its scroll owner's, all the same way: the
 * editor's blocks as the anchor's, never one about to be drawn, nothing
 * held while it is pulled past an end, and the reading place held as the
 * scroller or its column changes width. `resized`: what derives from the
 * column's width (its type size), told before the page is held. Returns
 * the stop.
 */
export function ownDocumentScroller(
  scroller: HTMLElement,
  column: Element,
  resized?: (width: number) => void,
): () => void {
  const stop = ownScroller(scroller, {
    blocks: () => scroller.querySelector(".ProseMirror"),
    changing: drawingChanges,
    stretched: () => scroller.hasAttribute(STRETCHED_ATTR),
  });
  const unwatch = [
    watchSize(scroller, { rewraps: true }),
    watchSize(column, {
      rewraps: true,
      resized: resized
        ? (entry) =>
            resized(
              entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width,
            )
        : undefined,
    }),
  ];
  return () => {
    for (const off of unwatch) off();
    stop();
  };
}
