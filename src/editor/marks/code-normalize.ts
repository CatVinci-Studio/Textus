import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import {
  sourceNormalizePlugin,
  type Crossed,
} from "../markdown/source-normalize";
import { cursorTouches } from "../cursor-touches";
import {
  codeEnds,
  codeParts,
  codeSource,
  isCodeShell,
  isCodeSpan,
  splitAroundCode,
} from "./code-source";

/**
 * Keeps an inline code node one code span as its source is edited: text
 * typed before or after its backticks moves out of it, a backtick deleted
 * leaves the rest as the text it now is, and a shell left empty goes. Only
 * typing counts; undo and redo restore code as it was.
 */

/** The caret's offset in the node at `pos`, or -1 when it isn't in it. */
function caretIn(tr: Transaction, pos: number, node: ProseNode): number {
  const { selection } = tr;
  const offset = selection.from - pos - 1;
  return selection.empty && offset >= 0 && offset <= node.content.size
    ? offset
    : -1;
}

/** The node at `pos` replaced by `parts` (text, or a code span's source in
 *  `code`), the caret kept at the same character. */
function rewrite(
  tr: Transaction,
  pos: number,
  node: ProseNode,
  parts: { lead?: string; code?: string; trail?: string },
  /** Where a caret at `offset` in the old source stands in the new one. */
  shift: (offset: number) => number = (offset) => offset,
) {
  const { schema } = tr.doc.type;
  const offset = caretIn(tr, pos, node);
  const lead = parts.lead ?? "";
  const code = parts.code ?? "";
  const nodes: ProseNode[] = [];
  if (lead) nodes.push(schema.text(lead));
  if (code) nodes.push(node.type.create(null, schema.text(code)));
  if (parts.trail) nodes.push(schema.text(parts.trail));
  tr.replaceWith(pos, pos + node.nodeSize, nodes);
  if (offset < 0) return;
  const at = shift(offset);
  // Text positions before the code, one more inside it, two more after it.
  const inCode = code && at > lead.length && at < lead.length + code.length;
  const after = code && at >= lead.length + code.length;
  const caret = pos + at + (inCode ? 1 : after ? 2 : 0);
  tr.setSelection(TextSelection.create(tr.doc, caret));
}

function normalize(state: EditorState, positions: number[], crossed: Crossed) {
  const tr = state.tr;
  for (const pos of [...positions].sort((a, b) => b - a)) {
    const node = tr.doc.nodeAt(pos);
    if (!node || !isCodeSpan(node)) continue;
    const text = node.textContent;
    const end = pos + node.nodeSize;
    const away = !cursorTouches(tr.selection, pos, end);
    if (!text) tr.delete(pos, end);
    else if (codeParts(text)) continue;
    else if (isCodeShell(text)) {
      // An empty shell waits for its code while the caret is on it; one
      // holding backticks is a fence being typed.
      if (away && text === "``") tr.delete(pos, end);
      continue;
    }
    // One end lost to a deletion across it: the code left, written whole.
    const opened = /^`+/.exec(text)?.[0].length ?? 0;
    const closed = /`+$/.exec(text)?.[0].length ?? 0;
    // No backtick at all: a part of code dropped or pasted in.
    const left = !text.includes("`")
      ? text
      : opened && !closed && crossed(pos, node, "end")
        ? text.slice(opened)
        : closed && !opened && crossed(pos, node, "start")
          ? text.slice(0, -closed)
          : null;
    if (left !== null) {
      const code = left ? codeSource(left) : "``";
      const { open } = codeEnds(code);
      rewrite(tr, pos, node, { code }, (offset) =>
        Math.max(open, Math.min(code.length - open, offset - opened + open)),
      );
      continue;
    }
    const split = splitAroundCode(text);
    if (split) {
      rewrite(tr, pos, node, split);
      continue;
    }
    // The same backticks at both ends and a run as long between (pasted
    // in): written with more.
    const fence = /^`+/.exec(text)?.[0].length ?? 0;
    const closing = /`+$/.exec(text)?.[0].length ?? 0;
    if (fence > 0 && fence === closing && text.length > fence * 2) {
      const code = codeSource(text.slice(fence, -fence));
      const grown = (code.length - text.length) / 2;
      rewrite(tr, pos, node, { code }, (offset) =>
        Math.max(0, Math.min(code.length, offset + grown)),
      );
      continue;
    }
    rewrite(tr, pos, node, { lead: text });
  }
  return tr.docChanged ? tr : null;
}

export const codeNormalizePlugin = $prose(() =>
  sourceNormalizePlugin({
    name: "code-normalize",
    match: isCodeSpan,
    whole: (node) => !!codeParts(node.textContent),
    // Code sits inside bold and the other spans.
    inside: (node) => node.type.name === "md_span",
    normalize,
    // WebKit draws the caret after code as inside it: what an input method
    // committed there moves out once it is done.
    afterIme: true,
  }),
);
