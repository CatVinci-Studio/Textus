import type { EditorView } from "@milkdown/kit/prose/view";
import { ownerOf } from "../../engine/scroll/scroll-owner";

/** Room kept above or below the caret's line at the top or the bottom. */
const SCROLL_MARGIN = 24;

/** The caret's line to the middle, top or bottom of the editor's scroller:
 *  the `scroll` editor op, Vim's zz, zt and zb. */
export function scrollCaretTo(
  view: EditorView,
  to: "center" | "top" | "bottom",
) {
  ownerOf(view.dom)?.goTo(view.coordsAtPos(view.state.selection.head), to, {
    margin: SCROLL_MARGIN,
  });
}
