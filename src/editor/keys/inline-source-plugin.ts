import {
  Plugin,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import type { Node, ResolvedPos } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";
import { stateWithLiveSelection } from "../live-selection";
import { isImeKey } from "../../platform/utils/ime";
import { cursorTouches } from "../cursor-touches";
import { hiddenParts } from "../markdown/wikilink-reveal";
import { hiddenLinkParts } from "../markdown/link-syntax";
import { codeEnds, isCodeSpan } from "../marks/code-source";
import {
  isInlineMath,
  isMathShell,
  mathDelims,
  mathEnds,
} from "../math/math-source";
import { deleteSpanDelimiter, emptySpan } from "../marks/span-keys";
import { isSpan } from "../marks/span-source";

/** A link's source, a wikilink, an embed, raw HTML, inline code or a
 *  formula: text edited as written, in a node of its own. (Bold and the
 *  other spans hold more than text; their keys are span-keys.ts.) */
const isInlineSource = (node: Node | null | undefined): node is Node =>
  !!node &&
  node.isInline &&
  !node.isText &&
  (!!node.type.spec.code || isInlineMath(node)) &&
  node.content.size > 0;

/** The kinds whose source is a pair of delimiters around a value: what an
 *  emptied one is, and where the caret stands in it. */
interface Held {
  match: (node: Node) => boolean;
  ends: (node: Node) => { open: number; close: number } | null;
  shell: (node: Node) => boolean;
  empty: (node: Node) => { text: string; caret: number };
}

const HELD: Held[] = [
  {
    match: isCodeSpan,
    ends: (node) => codeEnds(node.textContent),
    shell: (node) => node.textContent === "``",
    empty: () => ({ text: "``", caret: 1 }),
  },
  {
    match: isInlineMath,
    ends: mathEnds,
    shell: isMathShell,
    empty: (node) => {
      const { open, close } = mathDelims(node.attrs.delimiter as string);
      return { text: open + close, caret: open.length };
    },
  },
];

const heldOf = (node: Node | null | undefined) =>
  node ? HELD.find((held) => held.match(node)) : undefined;

/** An emptied shell ("``", "$$") the caret is in or beside, on the side a
 *  delete would reach it from: where it starts. */
function shellAt(state: EditorState, dir: -1 | 1): number | null {
  const { $from, empty } = state.selection;
  if (!empty) return null;
  const isShell = (node: Node | null | undefined) =>
    !!node && !!heldOf(node)?.shell(node);
  if (isShell($from.parent)) return $from.before();
  if (dir < 0 && isShell($from.nodeBefore))
    return $from.pos - $from.nodeBefore!.nodeSize;
  return dir > 0 && isShell($from.nodeAfter) ? $from.pos : null;
}

/** Backspace or Delete at an empty shell takes it whole, as erasing a pair
 *  of brackets does. */
const deleteShell =
  (dir: -1 | 1): Command =>
  (state, dispatch) => {
    const start = shellAt(state, dir);
    if (start === null) return false;
    const size = state.doc.nodeAt(start)!.nodeSize;
    dispatch?.(state.tr.delete(start, start + size));
    return true;
  };

/** Backspace or Delete over all of inline code or a formula, or all it
 *  holds: an empty shell is left, the caret in it; a second press removes
 *  it. */
const emptyHeld: Command = (state, dispatch) => {
  const { from, to, empty, $from, $to } = state.selection;
  if (empty) return false;
  let start: number;
  const around = heldOf($from.parent);
  if (around && $from.sameParent($to)) {
    const ends = around.ends($from.parent);
    if (!ends) return false;
    start = $from.before();
    const whole =
      $from.parentOffset <= ends.open &&
      $to.parentOffset >= $from.parent.content.size - ends.close;
    if (!whole) return false;
  } else {
    const node = state.doc.nodeAt(from);
    if (!heldOf(node) || to !== from + node!.nodeSize) return false;
    start = from;
  }
  const node = state.doc.nodeAt(start)!;
  const held = heldOf(node)!;
  if (held.shell(node) || !held.ends(node)) return false;
  if (dispatch) {
    const { text, caret } = held.empty(node);
    const tr = state.tr.insertText(text, start + 1, start + node.nodeSize - 1);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1 + caret)));
  }
  return true;
};

/** Backspace right after one deletes its last character. Left to the
 *  browser, the whole node went: a link, its text and address, at once. */
export const backspaceIntoSource: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || !isInlineSource($from.nodeBefore)) return false;
  const end = $from.pos - 1;
  dispatch?.(state.tr.delete(end - 1, end));
  return true;
};

/** Delete right before one deletes its first character. */
export const deleteIntoSource: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || !isInlineSource($from.nodeAfter)) return false;
  const start = $from.pos + 1;
  dispatch?.(state.tr.delete(start, start + 1));
  return true;
};

/** Each bracketed source's edges as offsets in its text, the shown part's
 *  while `hidden`; -1 or Infinity for an edge it lacks. */
const SOURCE_EDGES: Record<
  string,
  (text: string, hidden: boolean) => [number, number]
> = {
  wikilink: (text, hidden) => {
    const parts = hidden ? hiddenParts(text) : null;
    return [
      /^\[\[/.test(text) ? (parts ? parts[0][1] : 0) : -1,
      text.endsWith("]]") ? (parts ? parts[1][0] : text.length) : Infinity,
    ];
  },
  obsidian_embed: (text) => [
    /^!\[\[/.test(text) ? 0 : -1,
    text.endsWith("]]") ? text.length : Infinity,
  ],
  md_code_span: (text) => [0, text.length],
  math_inline: (text) => [0, text.length],
  link: (text, hidden) => {
    const parts = hiddenLinkParts(text);
    if (!parts) return [-1, Infinity];
    if (!hidden || parts.length < 2) return [0, text.length];
    return [parts[0][1], parts[parts.length - 1][0]];
  },
};

/** A caret on the outer side of a wikilink's, embed's or link's brackets,
 *  but in it: where it belongs, after or before the node; null elsewhere.
 *  With `hidden`, the brackets weren't drawn, so the shown text's own ends
 *  count. */
function outsideBrackets($pos: ResolvedPos, hidden = false): number | null {
  const node = $pos.parent;
  const edges = SOURCE_EDGES[node.type.name];
  if (!edges) return null;
  const [start, end] = edges(node.textContent, hidden);
  if ($pos.parentOffset >= end) return $pos.after();
  if ($pos.parentOffset <= start) return $pos.before();
  return null;
}

/** WebKit puts a click at a wikilink's or link's end inside it, so what was
 *  typed next joined it and Enter split it; the click lands outside instead. */
export function clickOutsideBrackets(
  transactions: readonly Transaction[],
  oldState: EditorState,
  state: EditorState,
) {
  const { selection } = state;
  if (!selection.empty || !transactions.some((tr) => tr.getMeta("pointer")))
    return null;
  const { $from } = selection;
  const hidden =
    $from.depth > 0 &&
    !cursorTouches(oldState.selection, $from.before(), $from.after());
  const outside = outsideBrackets($from, hidden);
  if (outside === null) return null;
  return state.tr.setSelection(TextSelection.create(state.doc, outside));
}

/**
 * Backspace on the one character right after a source node, or Delete on
 * the one right before: that character alone. Left to the browser, the
 * hidden syntax beside it (code's closing backtick) went with it.
 */
const deleteCharBeside =
  (dir: -1 | 1): Command =>
  (state, dispatch) => {
    const { $from, empty, from } = state.selection;
    const text = dir < 0 ? $from.nodeBefore : $from.nodeAfter;
    if (!empty || !text?.isText) return false;
    const chars = Array.from(text.text ?? "");
    if (chars.length === 0) return false;
    const size = (dir < 0 ? chars[chars.length - 1] : chars[0]).length;
    // The character is the whole of the text between the caret and the node.
    if (size !== text.nodeSize) return false;
    const $edge = state.doc.resolve(from + dir * size);
    const beside = dir < 0 ? $edge.nodeBefore : $edge.nodeAfter;
    if (!isInlineSource(beside) && !isSpan(beside)) return false;
    const start = Math.min(from, $edge.pos);
    if (dispatch) {
      const tr = state.tr.delete(start, start + size);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, start)));
    }
    return true;
  };

const first =
  (...commands: Command[]): Command =>
  (state, dispatch, view) =>
    commands.some((command) => command(state, dispatch, view));

const onKey: Record<string, Command> = {
  Backspace: first(
    emptySpan,
    deleteSpanDelimiter(-1),
    emptyHeld,
    deleteShell(-1),
    backspaceIntoSource,
    deleteCharBeside(-1),
  ),
  Delete: first(
    emptySpan,
    deleteSpanDelimiter(1),
    emptyHeld,
    deleteShell(1),
    deleteIntoSource,
    deleteCharBeside(1),
  ),
};

export const inlineSourcePlugin = $prose(
  () =>
    new Plugin({
      appendTransaction: (transactions, oldState, state) =>
        clickOutsideBrackets(transactions, oldState, state),
      props: {
        handleKeyDown(view, event) {
          if (event.metaKey || event.ctrlKey || event.altKey) return false;
          const command = onKey[event.key];
          if (!command || isImeKey(event, view)) return false;
          return command(stateWithLiveSelection(view), view.dispatch);
        },
      },
    }),
);
