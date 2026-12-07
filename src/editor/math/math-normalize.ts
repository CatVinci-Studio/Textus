import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import {
  sourceNormalizePlugin,
  type Crossed,
} from "../markdown/source-normalize";
import { isInlineMath, mathDelims, mathEnds } from "./math-source";

/**
 * Keeps an inline formula one formula as its source is edited: text typed
 * before its opening delimiter or after its closing one moves out of it, an
 * end lost to a deletion across it is written again, and a delimiter
 * edited away leaves the rest as the text it now is.
 */

/** How much of `text` is outside a formula in it: before its opening
 *  delimiter and after its closing one. Null when no whole formula is
 *  there, or nothing is outside it. */
function typedOutside(
  text: string,
  open: string,
  close: string,
): { lead: number; trail: number } | null {
  const lead = text.indexOf(open);
  const closeAt = text.lastIndexOf(close);
  if (lead < 0 || closeAt < lead + open.length) return null;
  const trail = text.length - closeAt - close.length;
  return lead || trail ? { lead, trail } : null;
}

function normalize(state: EditorState, positions: number[], crossed: Crossed) {
  const tr = state.tr;
  const { schema } = state;
  for (const pos of [...positions].sort((a, b) => b - a)) {
    const node = tr.doc.nodeAt(pos);
    if (!node || !isInlineMath(node) || mathEnds(node)) continue;
    const text = node.textContent;
    const end = pos + node.nodeSize;
    const offset = tr.selection.from - pos - 1;
    const caret = tr.selection.empty && offset >= 0 && offset <= text.length;
    const put = (nodes: ProseNode[], at: number) => {
      tr.replaceWith(pos, end, nodes);
      if (caret) tr.setSelection(TextSelection.create(tr.doc, at));
    };
    const { open, close } = mathDelims(node.attrs.delimiter as string);
    const outside = typedOutside(text, open, close);
    if (outside) {
      const { lead, trail } = outside;
      const inner = text.slice(lead, text.length - trail);
      put(
        [
          ...(lead ? [schema.text(text.slice(0, lead))] : []),
          node.type.create(node.attrs, schema.text(inner)),
          ...(trail ? [schema.text(text.slice(-trail))] : []),
        ],
        offset <= lead
          ? pos + offset
          : offset >= text.length - trail
            ? pos + offset + 2
            : pos + offset + 1,
      );
      continue;
    }
    // One end lost to a deletion across it, or a part of a formula dropped
    // in with neither: written whole again.
    const opens = text.startsWith(open);
    const closes = text.endsWith(close) && text.length > 0;
    const bare = !text.includes(open) && !text.includes(close);
    const mend =
      text.length > 0 &&
      (bare ||
        (opens && !closes && crossed(pos, node, "end")) ||
        (closes && !opens && crossed(pos, node, "start")));
    if (mend) {
      const lead = opens ? "" : open;
      const whole = `${lead}${text}${closes ? "" : close}`;
      put(
        [node.type.create(node.attrs, schema.text(whole))],
        pos + 1 + offset + lead.length,
      );
      continue;
    }
    // A delimiter was edited away: what is left, as text.
    put(text ? [schema.text(text)] : [], pos + offset);
  }
  return tr.docChanged ? tr : null;
}

export const mathNormalizePlugin = $prose(() =>
  sourceNormalizePlugin({
    name: "math-normalize",
    match: isInlineMath,
    whole: (node) => !!mathEnds(node),
    // A formula sits inside bold and the other spans.
    inside: (node) => node.type.name === "md_span",
    normalize,
    afterIme: true,
  }),
);
