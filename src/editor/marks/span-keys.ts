import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  TextSelection,
  type Command,
  type EditorState,
} from "@milkdown/kit/prose/state";
import {
  delimOf,
  innerRange,
  isSpan,
  isSpanShell,
  spanInner,
} from "./span-source";

/** Backspace and Delete at a span's delimiters: a delimiter goes whole, as
 *  one character, and what it enclosed is text again. */

interface Hit {
  pos: number;
  node: ProseNode;
  drop: "opening" | "closing";
}

/** The span whose delimiter a delete from the caret would reach, going
 *  back (`dir` -1) or forward. */
function delimiterAt(state: EditorState, dir: -1 | 1): Hit | null {
  const { $from, empty, from } = state.selection;
  if (!empty) return null;
  const parent = $from.parent;
  if (isSpan(parent)) {
    const pos = $from.before();
    const held = innerRange(parent, pos);
    if (dir < 0) {
      if (from > pos + 1 && from <= held.from)
        return { pos, node: parent, drop: "opening" };
      if (from > held.to) return { pos, node: parent, drop: "closing" };
    } else {
      if (from >= held.to && from < pos + parent.nodeSize - 1)
        return { pos, node: parent, drop: "closing" };
      if (from < held.from) return { pos, node: parent, drop: "opening" };
    }
    return null;
  }
  const beside = dir < 0 ? $from.nodeBefore : $from.nodeAfter;
  if (!beside || !isSpan(beside)) return null;
  return dir < 0
    ? { pos: from - beside.nodeSize, node: beside, drop: "closing" }
    : { pos: from, node: beside, drop: "opening" };
}

/**
 * Backspace deletes the delimiter to its left, Delete the one to its
 * right: the span unwraps into text that keeps the other delimiter
 * ("*hello*" minus its closer is "*hello"), and typing it again re-forms
 * the span. An empty shell goes whole.
 */
export const deleteSpanDelimiter =
  (dir: -1 | 1): Command =>
  (state, dispatch) => {
    const hit = delimiterAt(state, dir);
    if (!hit) return false;
    if (!dispatch) return true;
    const { pos, node, drop } = hit;
    const end = pos + node.nodeSize;
    if (isSpanShell(node)) {
      const tr = state.tr.delete(pos, end);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)));
      return true;
    }
    const delim = Fragment.from(state.schema.text(delimOf(node.attrs)));
    const left =
      drop === "closing"
        ? delim.append(spanInner(node))
        : spanInner(node).append(delim);
    const tr = state.tr.replaceWith(pos, end, left);
    const caret = drop === "closing" ? pos + left.size : pos;
    dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)));
    return true;
  };

/** Backspace or Delete over all a span holds, or all of the span: an empty
 *  shell is left, the caret in it; a second press removes it. */
export const emptySpan: Command = (state, dispatch) => {
  const { from, to, empty, $from, $to } = state.selection;
  if (empty) return false;
  let pos: number;
  if (isSpan($from.parent) && $from.sameParent($to)) {
    pos = $from.before();
    const held = innerRange($from.parent, pos);
    if (from > held.from || to < held.to) return false;
  } else {
    const node = state.doc.nodeAt(from);
    if (!node || !isSpan(node) || to !== from + node.nodeSize) return false;
    pos = from;
  }
  const node = state.doc.nodeAt(pos)!;
  const held = innerRange(node, pos);
  if (held.to <= held.from) return false;
  if (dispatch) {
    const tr = state.tr.delete(held.from, held.to);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, held.from)));
  }
  return true;
};
