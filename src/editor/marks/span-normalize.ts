import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { sourceNormalizePlugin } from "../markdown/source-normalize";
import { cursorTouches } from "../cursor-touches";
import { delimOf, isSpan, isSpanShell, spanEnds } from "./span-source";

/**
 * Keeps a span (bold, italic…) one span as its content is edited: text
 * typed before its opening delimiter or after its closing one moves out of
 * it, a delimiter edited away leaves what it held as the text it now is,
 * and a shell left empty goes.
 */

/** A span's content with what was typed outside its delimiters taken off:
 *  how many characters at each end, when the rest is a whole span. */
function typedOutside(node: ProseNode): { lead: number; trail: number } | null {
  const delim = delimOf(node.attrs);
  const first = node.firstChild;
  const last = node.lastChild;
  if (!first?.isText || !last?.isText) return null;
  const lead = Math.max(0, first.text!.indexOf(delim));
  const close = last.text!.lastIndexOf(delim);
  const trail = close < 0 ? 0 : last.text!.length - close - delim.length;
  if (lead === 0 && trail === 0) return null;
  if (lead + trail >= node.content.size) return null;
  const rest = node.content.cut(lead, node.content.size - trail);
  return spanEnds(node.type.create(node.attrs, rest)) === null
    ? null
    : { lead, trail };
}

/**
 * A span with a delimiter missing whole at one end or both: that delimiter
 * written again. So it is after a deletion from inside it to outside it,
 * and for a part of one dropped or pasted in. Null when a delimiter is
 * there in part (edited by hand): the span is then text. Backspace on a
 * delimiter never comes here; it unwraps the span itself (span-keys.ts).
 */
function mended(node: ProseNode) {
  const delim = delimOf(node.attrs);
  const text = Fragment.from(node.type.schema.text(delim));
  const first = node.firstChild?.isText ? node.firstChild.text! : "";
  const last = node.lastChild?.isText ? node.lastChild.text! : "";
  // One delimiter and nothing else is the opening one.
  const only = node.content.size === delim.length;
  const opens = first.startsWith(delim);
  const closes = !only && last.endsWith(delim);
  const partly =
    (!opens && first.startsWith(delim[0])) ||
    (!closes && !only && last.endsWith(delim[delim.length - 1]));
  if (partly) return null;
  let { content } = node;
  if (!opens) content = text.append(content);
  if (!closes) content = content.append(text);
  return { node: node.copy(content), lead: opens ? 0 : delim.length };
}

function normalize(state: EditorState, positions: number[]) {
  const tr = state.tr;
  const caretOffset = (pos: number, node: ProseNode) => {
    const offset = tr.selection.from - pos - 1;
    return tr.selection.empty && offset >= 0 && offset <= node.content.size
      ? offset
      : -1;
  };
  // From the last, so those before, and the spans around, keep their place.
  for (const pos of [...positions].sort((a, b) => b - a)) {
    const node = tr.doc.nodeAt(pos);
    if (!node || !isSpan(node)) continue;
    const end = pos + node.nodeSize;
    if (spanEnds(node) !== null) {
      if (isSpanShell(node) && !cursorTouches(tr.selection, pos, end))
        tr.delete(pos, end);
      continue;
    }
    const offset = caretOffset(pos, node);
    const outside = typedOutside(node);
    const whole = outside ? null : mended(node);
    if (whole) {
      tr.replaceWith(pos, end, whole.node);
      if (offset >= 0)
        tr.setSelection(
          TextSelection.create(tr.doc, pos + 1 + offset + whole.lead),
        );
      continue;
    }
    if (!outside) {
      // A delimiter was edited away: what it held, as text.
      tr.replaceWith(pos, end, node.content);
      if (offset >= 0)
        tr.setSelection(TextSelection.create(tr.doc, pos + offset));
      continue;
    }
    const { lead, trail } = outside;
    const size = node.content.size;
    const span = node.type.create(
      node.attrs,
      node.content.cut(lead, size - trail),
    );
    tr.replaceWith(pos, end, [
      ...(lead
        ? [state.schema.text(node.firstChild!.text!.slice(0, lead))]
        : []),
      span,
      ...(trail
        ? [state.schema.text(node.lastChild!.text!.slice(-trail))]
        : []),
    ]);
    if (offset < 0) continue;
    const caret =
      offset <= lead
        ? pos + offset
        : offset >= size - trail
          ? pos + offset + 2
          : pos + offset + 1;
    tr.setSelection(TextSelection.create(tr.doc, caret));
  }
  return tr.docChanged ? tr : null;
}

export const spanNormalizePlugin = $prose(() =>
  sourceNormalizePlugin({
    name: "span-normalize",
    match: isSpan,
    whole: (node) => spanEnds(node) !== null && !isSpanShell(node),
    inside: isSpan,
    normalize: (state, positions) => normalize(state, positions),
    afterIme: true,
  }),
);
