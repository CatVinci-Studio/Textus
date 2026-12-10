import {
  PluginKey,
  TextSelection,
  type EditorState,
  type StateField,
  type Transaction,
} from "@milkdown/kit/prose/state";
import type {
  Node as ProseNode,
  ResolvedPos,
  Slice,
} from "@milkdown/kit/prose/model";
import { typedLinkEndingAt } from "../markdown/link-input-rule";

/** Each opening bracket or quote and its partner. The full-width ones are
 *  what Chinese and Japanese input methods commit. */
export const BRACKET_PAIRS: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "「": "」",
  "『": "』",
  "（": "）",
  "【": "】",
  "《": "》",
  "“": "”",
  "‘": "’",
};

const WORD_CHAR = /^[\p{L}\p{N}_]$/u;
/** The text before the caret ends in a web address being typed. */
const URL_BEFORE = /(?:^|\s)(?:[a-z][\w+.-]*:\/\/|www\.)\S*$/iu;

/** A closing partner put in by a bracket rule, still where it was put. */
export interface Pair {
  open: number;
  close: number;
  closer: string;
  /** The opener is gone, taken by a rule (a typed link's, when an input
   *  method commits the ")"). Only that closer is still stepped over. */
  orphan?: boolean;
}

/** The typing plugin's key: its state is the pairs put in. */
export const pairsKey = new PluginKey<Pair[]>("bracket-autopair");

const INLINE_NODE = "￼";

/** The character after `$pos`: "" at the end of its line and INLINE_NODE
 *  for an inline node that isn't text. */
function charAfter($pos: ResolvedPos): string {
  const node = $pos.nodeAfter;
  if (!node || node.type.name === "hardbreak") return "";
  return node.isText ? node.text!.charAt(0) : INLINE_NODE;
}

export function charBefore($pos: ResolvedPos): string {
  const node = $pos.nodeBefore;
  if (!node || node.type.name === "hardbreak") return "";
  return node.isText ? node.text!.slice(-1) : INLINE_NODE;
}

export function charAt(doc: ProseNode, pos: number): string {
  if (pos < 0 || pos >= doc.content.size) return "";
  return charAfter(doc.resolve(pos));
}

/** Text where brackets are typed as they are: code, maths, raw HTML and
 *  a link's source. */
export function isVerbatim($pos: ResolvedPos): boolean {
  const parent = $pos.parent;
  if (!parent.isTextblock && !parent.isInline) return true;
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.spec.code || node.type.name === "math_inline") return true;
  }
  return false;
}

/**
 * Whether an `opener` before `$after` gets its partner: not in verbatim
 * text, not right before a word or inline node (the user is wrapping it),
 * not in a web address, and a `'` not after a word (don't, it's).
 */
export function pairsHere(
  $after: ResolvedPos,
  opener: string,
  before: string,
): boolean {
  if (isVerbatim($after)) return false;
  const next = charAfter($after);
  if (next === INLINE_NODE || WORD_CHAR.test(next)) return false;
  if (opener === "'" && (before === INLINE_NODE || WORD_CHAR.test(before)))
    return false;
  const textBefore = $after.parent.textBetween(
    0,
    $after.parentOffset,
    undefined,
    INLINE_NODE,
  );
  return !URL_BEFORE.test(textBefore);
}

export function pairsOf(state: EditorState): Pair[] {
  return pairsKey.getState(state) ?? [];
}

export function track(tr: Transaction, pair: Pair): Transaction {
  return tr.setMeta(pairsKey, pair);
}

/** The pair whose untouched closer stands at `pos`. */
export function pairClosingAt(
  state: EditorState,
  pos: number,
): Pair | undefined {
  return pairsOf(state).find((pair) => pair.close === pos);
}

/** Typing `opener` over a selection in one textblock: the selection, kept
 *  selected, between the opener and its partner. */
export function wrap(
  tr: Transaction,
  from: number,
  to: number,
  opener: string,
  content?: Slice,
): Transaction {
  const closer = BRACKET_PAIRS[opener];
  if (content) tr.replace(from, from, content);
  const end = content ? from + content.size : to;
  tr.insertText(closer, end).insertText(opener, from);
  return tr.setSelection(TextSelection.create(tr.doc, from + 1, end + 1));
}

/** The pairs put in and still standing: each mapped through a change, and
 *  dropped once the caret leaves it or either end is no longer its own. */
export const pairsState: StateField<Pair[]> = {
  init: () => [],
  apply(tr, pairs, _old, state) {
    if (!pairs.length && !tr.getMeta(pairsKey)) return pairs;
    const added = tr.getMeta(pairsKey) as Pair | undefined;
    const next: Pair[] = [];
    for (const pair of added ? [...pairs, added] : pairs) {
      let mapped = pair;
      if (pair !== added) {
        const open = tr.mapping.mapResult(pair.open, -1);
        mapped = {
          ...pair,
          open: open.pos,
          close: tr.mapping.map(pair.close, 1),
          orphan: pair.orphan || open.deleted,
        };
      }
      const { from, to } = state.selection;
      if (
        mapped.close > mapped.open &&
        from > mapped.open &&
        to <= mapped.close &&
        (mapped.orphan ||
          BRACKET_PAIRS[charAt(state.doc, mapped.open)] === mapped.closer) &&
        charAt(state.doc, mapped.close) === mapped.closer
      )
        next.push(mapped);
    }
    return next;
  },
};

/** A ")" put in after `[text](url` is a link's end the user never typed:
 *  moving past it makes the link, as typing it would have. */
export function linkOnLeavingItsParen(
  trs: readonly Transaction[],
  oldState: EditorState,
  newState: EditorState,
): Transaction | null {
  const before = pairsOf(oldState).filter(
    (pair) => pair.closer === ")" && !pair.orphan,
  );
  if (!before.length) return null;
  const after = pairsOf(newState);
  for (const pair of before) {
    let close = pair.close;
    for (const tr of trs) close = tr.mapping.map(close, 1);
    if (after.some((p) => p.close === close)) continue;
    if (charAt(newState.doc, close) !== ")") continue;
    const tr = typedLinkEndingAt(newState, close + 1);
    if (tr) return tr;
  }
  return null;
}
