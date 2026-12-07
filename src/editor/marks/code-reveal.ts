import { Decoration } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import type { Reveal } from "../reveal-state";
import { sourceRevealPlugin } from "../source-reveal";
import { codeEnds, isCodeSpan } from "./code-source";

const reveal: Reveal = {
  match: isCodeSpan,
  decorate(node, pos, touches) {
    const { open, close } = codeEnds(node.textContent);
    const start = pos + 1;
    const end = pos + node.nodeSize - 1;
    const shown = touches(pos, pos + node.nodeSize);
    const spec = {
      class: shown ? "link-source-syntax" : "link-source-hidden",
      spellcheck: "false",
    };
    const parts: [number, number][] = [
      [start, start + open],
      [end - close, end],
    ];
    return parts
      .filter(([from, to]) => to > from)
      .map(([from, to]) => Decoration.inline(from, to, spec));
  },
};

/** Inline code reads as its code; its backticks show while the caret is on
 *  it. Left and Right pass an edge of it in one step: just outside and just
 *  inside are one place on screen. */
export const codeRevealPlugin = $prose(() =>
  sourceRevealPlugin("code-reveal", reveal),
);
