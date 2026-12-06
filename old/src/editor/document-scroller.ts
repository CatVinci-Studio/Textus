import { STRETCHED_ATTR } from "../engine/controls/elastic-overscroll";
import { ownScroller, watchSize } from "../engine/scroll/scroll-owner";
import { drawingChanges } from "./reading-place";

/**
 * A scroller a document is drawn in - a tab's page, or Source and
 * Preview's preview - made its scroll owner's, all the same way: the
 * editor's blocks as the anchor's, never one about to be drawn, nothing
 * held while it is pulled past an end, and the reading place held as the
 * scroller or its column changes width. `resized`: what derives from the
 * column's width (its type size), told before the page is held. The
 * pane's width is written on the column too (`--doc-pane-w`): a table
 * runs on past the text up to it (editor-lists-tables.css). Returns the
 * stop.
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
  tellPaneWidth(column, scroller.clientWidth);
  const unwatch = [
    watchSize(scroller, {
      rewraps: true,
      resized: (entry) =>
        tellPaneWidth(
          column,
          entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width,
        ),
    }),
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

/** `--doc-pane-w` on `column`, written only as it changes: the pane's
 *  width, which nothing else in CSS can see without a size container
 *  (column-type.ts says why there is none). 0 while hidden: kept. */
function tellPaneWidth(column: Element, width: number): void {
  if (!(width > 0) || !(column instanceof HTMLElement)) return;
  const next = `${Math.round(width)}px`;
  if (column.style.getPropertyValue("--doc-pane-w") !== next)
    column.style.setProperty("--doc-pane-w", next);
}
