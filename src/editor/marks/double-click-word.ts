import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, TextSelection } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { isInlineMath } from "../math/math-source";
import { isCodeSpan } from "./code-source";
import { isSpan } from "./span-source";

const wordSegmenter: Intl.Segmenter | undefined =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : undefined;

/**
 * The word at `pos` inside a bold or italic span, inline code or a formula,
 * cut as a double click would (Intl.Segmenter, so Chinese too); null
 * outside one holding plain text, or on a space.
 */
function wordAt(
  doc: ProseNode,
  pos: number,
): { from: number; to: number } | null {
  if (!wordSegmenter || pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (!isCodeSpan(parent) && !isSpan(parent) && !isInlineMath(parent))
    return null;
  // Between one span's edge and another's inside it, the word is in the
  // inner one.
  const inner = [$pos.nodeAfter, $pos.nodeBefore].findIndex(isSpan);
  if (inner === 0) return wordAt(doc, pos + 1);
  if (inner === 1) return wordAt(doc, pos - 1);
  let text = "";
  let plain = true;
  parent.forEach((child) => {
    if (child.isText) text += child.text;
    else plain = false;
  });
  if (!plain || !text) return null;
  const offset = $pos.parentOffset;
  for (const seg of wordSegmenter.segment(text)) {
    const end = seg.index + seg.segment.length;
    if (offset < seg.index || offset > end) continue;
    if (!seg.isWordLike) continue;
    const start = $pos.start();
    return { from: start + seg.index, to: start + end };
  }
  return null;
}

/**
 * A double click on a bold or italic word selects that word. The first
 * press shows the span's `**` and moves the text, so WebKit took the second
 * press for the wrong place; the word under the first press is used.
 */
export const doubleClickWordPlugin = $prose(() => {
  // Where the first press of a possible double click landed, read before it
  // showed a span's delimiters.
  let firstPress: number | null = null;
  return new Plugin({
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          if (
            event.button !== 0 ||
            event.shiftKey ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
          ) {
            firstPress = null;
            return false;
          }
          if (event.detail === 1) {
            const hit = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            firstPress = hit ? hit.pos : null;
            return false;
          }
          const first = firstPress;
          firstPress = null;
          // The browser counts the presses by the system's double-click
          // time and distance.
          if (event.detail !== 2 || first === null) return false;
          const word = wordAt(view.state.doc, first);
          if (!word) return false;
          event.preventDefault();
          view.focus();
          view.dispatch(
            view.state.tr.setSelection(
              TextSelection.create(view.state.doc, word.from, word.to),
            ),
          );
          return true;
        },
      },
    },
  });
});
