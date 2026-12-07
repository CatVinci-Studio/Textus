import { TextSelection } from "@milkdown/kit/prose/state";
import { Fragment } from "@milkdown/kit/prose/model";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import {
  enclosureDelims,
  isEnclosure,
  isEnclosureName,
} from "./enclosure-runs";
import type { DeleteAction } from "./enclosure-moves";

/** The enclosure deletes, and keeping a composition at the caret beside an
 *  enclosure, applied to the view. */

/** Remove an empty shell entirely, like erasing an auto-closed bracket pair. */
function deleteShell(view: EditorView, start: number, node: ProseNode): void {
  const tr = view.state.tr.delete(start, start + node.nodeSize);
  tr.setSelection(TextSelection.create(tr.doc, start));
  view.dispatch(tr);
}

/**
 * Delete one of a node's delimiters: the node unwraps into literal text
 * that keeps the other delimiter ("*hello*" minus its closer -> "*hello").
 * Retyping the deleted delimiter re-forms the enclosure.
 */
function deleteDelimiter(
  view: EditorView,
  start: number,
  node: ProseNode,
  drop: "opening" | "closing",
): void {
  const { state } = view;
  const { open, close } = enclosureDelims(node);
  const frag =
    drop === "closing"
      ? Fragment.from(state.schema.text(open)).append(node.content)
      : node.content.append(Fragment.from(state.schema.text(close)));
  const tr = state.tr.replaceWith(start, start + node.nodeSize, frag);
  tr.setSelection(
    TextSelection.create(
      tr.doc,
      drop === "closing" ? start + frag.size : start,
    ),
  );
  view.dispatch(tr);
}

export function applyDeleteAction(
  view: EditorView,
  action: DeleteAction,
): void {
  if (action.kind === "deleteShell")
    deleteShell(view, action.start, action.node);
  else deleteDelimiter(view, action.start, action.node, action.drop);
}

/**
 * The IME counterpart of redirecting misattributed input: WKWebView pulls
 * composed text into an adjacent enclosure, and nothing may dispatch during
 * composition. So the enclosures beside the caret are snapshotted at
 * compositionstart and the text moved back out after compositionend; any
 * mismatch with the snapshot bails rather than mangle text.
 */
export interface CompositionAnchor {
  side: "before" | "after";
  nodeStart: number;
  contentSize: number;
}

export function snapshotAdjacentEnclosures(
  state: EditorState,
): CompositionAnchor[] {
  const sel = state.selection;
  if (!sel.empty) return [];
  const $pos = sel.$from;
  // Composing inside code or maths stays there. Inside bold, text pulled into
  // the code beside the caret goes back out: `**a `b`|**`.
  const { name } = $pos.parent.type;
  if (isEnclosureName(name) && name !== "md_span") return [];
  const anchors: CompositionAnchor[] = [];
  // An empty one is a shell just opened, waiting for this very text
  // (shellAtCaret): what lands in it stays.
  const before = $pos.nodeBefore;
  if (before && isEnclosure(before) && !before.isBlock && before.content.size) {
    anchors.push({
      side: "after",
      nodeStart: sel.from - before.nodeSize,
      contentSize: before.content.size,
    });
  }
  const after = $pos.nodeAfter;
  if (after && isEnclosure(after) && !after.isBlock && after.content.size) {
    anchors.push({
      side: "before",
      nodeStart: sel.from,
      contentSize: after.content.size,
    });
  }
  return anchors;
}

/**
 * First line of defense: collapse the DOM selection into the adjacent text
 * node, so WKWebView's ambiguous boundary position can't pull the preedit
 * inside. Only the DOM selection is touched, which is composition-safe.
 */
export function pinDomCaretForComposition(
  view: EditorView,
  anchors: CompositionAnchor[],
): void {
  if (anchors.length !== 1) return; // caret between two enclosures - no text node to anchor into
  const bias = anchors[0].side === "after" ? 1 : -1; // lean away from the enclosure
  const sel = view.state.selection;
  let domPos: { node: globalThis.Node; offset: number };
  try {
    domPos = view.domAtPos(sel.from, bias);
  } catch {
    return;
  }
  if (domPos.node.nodeType !== Node.TEXT_NODE) return; // only a real text position is unambiguous
  const root = view.root as {
    getSelection?: () => globalThis.Selection | null;
  };
  const domSel = root.getSelection ? root.getSelection() : null;
  if (!domSel) return;
  try {
    domSel.collapse(domPos.node, domPos.offset);
  } catch {
    /* leave the fallback relocation to handle it */
  }
}

export function relocateComposedText(
  view: EditorView,
  anchors: CompositionAnchor[],
): void {
  const { state } = view;
  const sel = state.selection;
  if (!sel.empty) return;
  const $pos = sel.$from;
  const parent = $pos.parent;
  if (!isEnclosureName(parent.type.name)) return; // the text landed where the caret was - nothing to do
  const nodeStart = $pos.before($pos.depth);

  for (const anchor of anchors) {
    if (anchor.nodeStart !== nodeStart) continue;
    const grown = parent.content.size - anchor.contentSize;
    if (grown <= 0) continue;
    const contentStart = nodeStart + 1;

    if (anchor.side === "after") {
      // Committed text is the tail of the content, caret right after it.
      const from = contentStart + anchor.contentSize;
      const to = contentStart + parent.content.size;
      if (sel.from !== to) continue;
      const text = parent.textBetween(anchor.contentSize, parent.content.size);
      if (text.length !== grown) continue; // non-text content appeared - don't guess
      const tr = state.tr.delete(from, to);
      const insertAt = nodeStart + parent.nodeSize - grown; // right after the shrunk node
      tr.insertText(text, insertAt);
      tr.setSelection(TextSelection.create(tr.doc, insertAt + text.length));
      view.dispatch(tr);
    } else {
      // Mirror case: text got prepended to the content.
      const to = contentStart + grown;
      if (sel.from !== to) continue;
      const text = parent.textBetween(0, grown);
      if (text.length !== grown) continue;
      const tr = state.tr.delete(contentStart, to);
      tr.insertText(text, nodeStart);
      tr.setSelection(TextSelection.create(tr.doc, nodeStart + text.length));
      view.dispatch(tr);
    }
    return;
  }
}

/** An empty shell the caret is in or right beside: one just opened (a typed
 *  "**"), which the text about to be composed is for. */
export interface OpenShell {
  start: number;
  node: ProseNode;
}

const emptyShell = (node: ProseNode | null | undefined): node is ProseNode =>
  !!node && isEnclosure(node) && !node.isBlock && node.content.size === 0;

export function shellAtCaret(state: EditorState): OpenShell | null {
  const sel = state.selection;
  if (!sel.empty) return null;
  const $pos = sel.$from;
  if (emptyShell($pos.parent))
    return { start: $pos.before($pos.depth), node: $pos.parent };
  if (emptyShell($pos.nodeBefore))
    return {
      start: sel.from - $pos.nodeBefore.nodeSize,
      node: $pos.nodeBefore,
    };
  if (emptyShell($pos.nodeAfter))
    return { start: sel.from, node: $pos.nodeAfter };
  return null;
}

/**
 * The text composed at an open shell, put in it. An empty inline element
 * holds no text node for the engine to compose in, so WebKitGTK (and
 * WKWebView at times) composes beside it: the commit is read as plain text
 * next to the shell, or in its place once the shell, still empty, is gone
 * (#928: "**" then pinyin left the words with no bold). Anything but that
 * exact text beside where the shell was is left alone.
 */
export function composedIntoShell(
  view: EditorView,
  shell: OpenShell,
  committed: string,
): void {
  const { state } = view;
  const { doc } = state;
  const size = committed.length;
  if (!size || shell.start > doc.content.size) return;
  const shellAt = (pos: number) => {
    const node = pos <= doc.content.size ? doc.nodeAt(pos) : null;
    return node && node.type === shell.node.type && node.sameMarkup(shell.node)
      ? node
      : null;
  };
  const textAt = (from: number) =>
    from + size <= doc.content.size &&
    doc.textBetween(from, from + size, "\n", "\uFFFC") === committed;
  const caretAfter = (from: number) => state.selection.from === from + size;
  const { start } = shell;
  const here = shellAt(start);
  if (here?.content.size) return; // it landed inside
  // The words after the shell, before it (which moved it on), or where it
  // was: each with the caret right after them.
  const after = here && textAt(start + here.nodeSize) ? here.nodeSize : null;
  const moved = !here && textAt(start) ? shellAt(start + size) : null;
  if (moved?.content.size) return;
  const textFrom = after !== null ? start + after : start;
  if (!(after !== null || textAt(start)) || !caretAfter(textFrom)) return;
  const shellSize = after ?? moved?.nodeSize ?? 0;
  const filled = shell.node.type.create(
    shell.node.attrs,
    state.schema.text(committed),
  );
  const tr = state.tr.replaceWith(start, start + size + shellSize, filled);
  tr.setSelection(TextSelection.create(tr.doc, start + 1 + size));
  view.dispatch(tr);
}
