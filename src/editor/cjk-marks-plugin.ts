import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Decoration } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { cjkMarks } from "./cjk-marks";
import { wordsIn } from "./marks/span-source";
import {
  settledApply,
  settledFlush,
  settledInit,
  type BlockDecorator,
  type Settled,
} from "./settled-decorations";

/** On “ ” ‘ ’ … — that a Chinese, Japanese or Korean run owns: the
 *  stylesheets lead its stack with the punctuation face of the text's
 *  language, set full-width (engine/tokens/cjk-punct.css). */
export const CJK_MARK_CLASS = "cjk-mark";

const key = new PluginKey<Settled>("cjk-marks");

/** Text that is drawn as text: not code, whose marks are its own. */
const isProse = (node: ProseNode) => node.isTextblock && !node.type.spec.code;

/** The block's marks a CJK run owns, read from its text across bold and
 *  the like; inline code, a link's source and pictures read as one neutral
 *  character. */
function marksOf(block: ProseNode, blockPos: number): Decoration[] {
  let text = "";
  const runs: { start: number; pos: number }[] = [];
  const read = (parent: ProseNode, contentPos: number) =>
    parent.forEach((child, offset) => {
      const pos = contentPos + offset;
      if (child.isText) {
        // Not a span's delimiters: they aren't drawn, and are no neighbours.
        const [from, to] = wordsIn(parent, child);
        runs.push({ start: text.length, pos: pos + from });
        text += child.text!.slice(from, to);
      } else if (child.isLeaf || child.type.spec.code) text += "￼";
      else read(child, pos + 1);
    });
  read(block, blockPos + 1);
  const out: Decoration[] = [];
  let r = 0;
  for (const [from, to] of cjkMarks(text))
    for (let i = from; i < to; i++) {
      while (r + 1 < runs.length && runs[r + 1].start <= i) r++;
      const pos = runs[r].pos + i - runs[r].start;
      const last = out[out.length - 1];
      if (last && last.to === pos)
        out[out.length - 1] = Decoration.inline(last.from, pos + 1, MARK);
      else out.push(Decoration.inline(pos, pos + 1, MARK));
    }
  return out;
}

const MARK = { class: CJK_MARK_CLASS };
const BLOCKS: BlockDecorator = { match: isProse, decorate: marksOf };

/**
 * The shared punctuation of CJK runs marked (cjk-marks.ts), so it is drawn
 * full-width there and half-width in Latin text in the same document. Kept
 * by the blocks each edit touched; decorations only, never saved; an HTML
 * or PDF export copies the marked text with the stylesheets.
 */
export const cjkMarksPlugin = $prose(
  () =>
    new Plugin<Settled>({
      key,
      state: {
        init: (_, { doc }) => settledInit(doc, BLOCKS),
        apply: (tr, prev) => settledApply(prev, tr, BLOCKS),
      },
      props: {
        decorations: (state) => key.getState(state)?.set,
        handleDOMEvents: { compositionend: settledFlush(key) },
      },
    }),
);
