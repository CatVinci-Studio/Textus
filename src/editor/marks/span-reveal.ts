import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Decoration } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import type { Reveal, Touches } from "../reveal-state";
import { sourceRevealPlugin } from "../source-reveal";
import { delimOf, isSpan, spanEnds, spanInner } from "./span-source";

/** A span's delimiters, and those of the spans in it, hidden or shown.
 *  `withOuter`: it is all its outer span holds, and that one is shown, so
 *  the two read as one run (`***`). */
function draw(
  node: ProseNode,
  pos: number,
  touches: Touches,
  withOuter: boolean,
  out: Decoration[],
) {
  const end = pos + node.nodeSize;
  const size = spanEnds(node);
  const shown = touches(pos, end) || withOuter;
  if (size !== null && size > 0) {
    const spec = {
      class: shown ? "link-source-syntax" : "link-source-hidden",
      spellcheck: "false",
    };
    out.push(
      Decoration.inline(pos + 1, pos + 1 + size, spec),
      Decoration.inline(end - 1 - size, end - 1, spec),
    );
  }
  const sole = size !== null && spanInner(node).childCount === 1;
  node.forEach((child, offset) => {
    if (isSpan(child))
      draw(child, pos + 1 + offset, touches, shown && sole, out);
  });
}

const reveal: Reveal = {
  match: isSpan,
  decorate(node, pos, touches) {
    const out: Decoration[] = [];
    draw(node, pos, touches, false, out);
    return out;
  },
};

const ends = (node: ProseNode): [number, number] => {
  const size = delimOf(node.attrs).length;
  return [size, size];
};

/** Bold, italic and the other spans read without their delimiters; those
 *  show while the caret is on the span. Left and Right pass a delimiter in
 *  one step, as one character. */
export const spanRevealPlugin = $prose(() =>
  sourceRevealPlugin("span-reveal", reveal, ends),
);
