import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import type {
  Node as ProseNode,
  ResolvedPos,
  Slice,
} from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { stateWithLiveSelection } from "../live-selection";
import { afterComposition, isImeKey } from "../../platform/utils/ime";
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

/** The straight quote each of the system's smart quotes stands for. */
const SMART_QUOTES: Readonly<Record<string, string>> = {
  "“": '"',
  "”": '"',
  "‘": "'",
  "’": "'",
};

/** The system's smart quotes (macOS, on by default) swapping a typed quote
 *  for a curly one after it went in: the quote was paired or stepped over by
 *  then, so the swap lands on the wrong character. Typed quotes stay as
 *  typed; other replacements (spelling) go ahead. */
function isSmartQuote(event: InputEvent): boolean {
  if (event.inputType !== "insertReplacementText") return false;
  const curly = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
  const straight = SMART_QUOTES[curly];
  const [target] = event.getTargetRanges();
  if (!straight || !target) return false;
  const range = document.createRange();
  range.setStart(target.startContainer, target.startOffset);
  range.setEnd(target.endContainer, target.endOffset);
  return range.toString() === straight;
}

const WORD_CHAR = /^[\p{L}\p{N}_]$/u;
/** The text before the caret ends in a web address being typed. */
const URL_BEFORE = /(?:^|\s)(?:[a-z][\w+.-]*:\/\/|www\.)\S*$/iu;

/** A closing partner put in by this plugin, still where it was put. */
interface Pair {
  open: number;
  close: number;
  closer: string;
  /** The opener is gone, taken by a rule (a typed link's, when an input
   *  method commits the ")"). Only that closer is still stepped over. */
  orphan?: boolean;
}

const pairsKey = new PluginKey<Pair[]>("bracket-autopair");

const INLINE_NODE = "\uFFFC";

/** The character after `$pos`: "" at the end of its line and INLINE_NODE
 *  for an inline node that isn't text. */
function charAfter($pos: ResolvedPos): string {
  const node = $pos.nodeAfter;
  if (!node || node.type.name === "hardbreak") return "";
  return node.isText ? node.text!.charAt(0) : INLINE_NODE;
}

function charBefore($pos: ResolvedPos): string {
  const node = $pos.nodeBefore;
  if (!node || node.type.name === "hardbreak") return "";
  return node.isText ? node.text!.slice(-1) : INLINE_NODE;
}

function charAt(doc: ProseNode, pos: number): string {
  if (pos < 0 || pos >= doc.content.size) return "";
  return charAfter(doc.resolve(pos));
}

/** Text where brackets are typed as they are: code, maths, raw HTML and
 *  a link's source. */
function isVerbatim($pos: ResolvedPos): boolean {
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
function pairsHere(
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

function pairsOf(state: EditorState): Pair[] {
  return pairsKey.getState(state) ?? [];
}

function track(tr: Transaction, pair: Pair): Transaction {
  return tr.setMeta(pairsKey, pair);
}

/** The pair whose untouched closer stands at `pos`. */
function pairClosingAt(state: EditorState, pos: number): Pair | undefined {
  return pairsOf(state).find((pair) => pair.close === pos);
}

/** Typing `opener` over a selection in one textblock: the selection, kept
 *  selected, between the opener and its partner. */
function wrap(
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

/** What stood at the caret when a composition began: the selection it
 *  replaces, and the closer this plugin put in after the caret. */
interface BeforeComposition {
  wrapped?: { from: number; content: Slice; sizeAfter: number };
  /** WebKit takes the preedit out and puts the commit in, and a change of
   *  text next to the same text is read where it is furthest right: a
   *  committed `"` before the `"` put in reads as the put-in one taken out.
   *  A composition only changes what is before the caret, so the closer is
   *  known again by its distance from the document's end. */
  closing?: { pair: Pair; fromEnd: number };
}

/** The pair closing at the caret, or the one that closed there when the
 *  composition began. */
function closingAfterComposition(
  state: EditorState,
  closing: BeforeComposition["closing"],
): Pair | undefined {
  const caret = state.selection.from;
  const pair = pairClosingAt(state, caret);
  if (pair || !closing) return pair;
  return state.doc.content.size - caret === closing.fromEnd
    ? closing.pair
    : undefined;
}

/** After an input method committed `committed`: what typing its last
 *  character would have done. */
function pairAfterComposition(
  view: EditorView,
  committed: string,
  { wrapped, closing }: BeforeComposition,
): boolean {
  const { state } = view;
  const sel = state.selection;
  if (!sel.empty || !committed) return false;
  const typed = [...committed].at(-1)!;
  const caret = sel.from;
  const typedBefore = charAt(state.doc, caret - typed.length) === typed;

  // The closer typed in front of one this plugin put in: one closer. Or taken
  // by a rule with its opener (an orphan): none left over.
  const pair = closingAfterComposition(state, closing);
  if (
    pair?.closer === typed &&
    charAt(state.doc, caret) === typed &&
    (typedBefore || pair.orphan)
  ) {
    view.dispatch(state.tr.delete(caret, caret + typed.length));
    return true;
  }
  if (!typedBefore) return false;

  const closer = BRACKET_PAIRS[typed];
  if (!closer) return false;
  const open = caret - typed.length;
  if (pairsOf(state).some((p) => p.open === open)) return false;
  if (
    wrapped &&
    committed === typed &&
    wrapped.from === open &&
    state.doc.content.size === wrapped.sizeAfter
  ) {
    // The opener stands where the selection was: the selection goes back
    // after it, and the partner after that.
    const tr = state.tr.delete(open, caret);
    view.dispatch(
      track(wrap(tr, open, open, typed, wrapped.content), {
        open,
        close: open + 1 + wrapped.content.size,
        closer,
      }),
    );
    return true;
  }
  const $open = state.doc.resolve(open);
  if (!pairsHere(state.doc.resolve(caret), typed, charBefore($open)))
    return false;
  const tr = state.tr.insertText(closer, caret);
  tr.setSelection(TextSelection.create(tr.doc, caret));
  view.dispatch(track(tr, { open, close: caret, closer }));
  return true;
}

/**
 * Brackets and quotes typed with their partner, as in Typora: the closer
 * typed in front of it steps over it, Backspace takes both while nothing is
 * between, and an opener over a selection wraps it. Only partners put in
 * here are stepped over. Input methods' brackets are paired once their
 * composition has ended.
 */
export const createBracketAutopairPlugin = (options: {
  enabled: () => boolean;
}) =>
  $prose(() => {
    let before: BeforeComposition = {};
    return new Plugin<Pair[]>({
      key: pairsKey,
      state: {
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
                BRACKET_PAIRS[charAt(state.doc, mapped.open)] ===
                  mapped.closer) &&
              charAt(state.doc, mapped.close) === mapped.closer
            )
              next.push(mapped);
          }
          return next;
        },
      },
      // A ")" put in after `[text](url` is a link's end the user never typed:
      // moving past it makes the link, as typing it would have.
      appendTransaction(trs, oldState, newState) {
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
      },
      props: {
        handleTextInput(view, from, to, text) {
          // Dispatching mid-composition aborts the preedit; compositionend takes over.
          if (view.composing || !options.enabled()) return false;
          const { state } = view;

          if (from === to) {
            const pair = pairClosingAt(state, from);
            if (pair && pair.closer === text) {
              // The typed closer goes in as usual, so the rules that act on it (a
              // typed link's ")", a wikilink's "]]") still see it.
              view.dispatch(state.tr.delete(from, from + text.length));
              return false;
            }
          }

          const closer = BRACKET_PAIRS[text];
          if (!closer) return false;
          const $from = state.doc.resolve(from);
          if (from !== to) {
            const $to = state.doc.resolve(to);
            if (!$from.sameParent($to) || isVerbatim($from)) return false;
            view.dispatch(
              track(wrap(state.tr, from, to, text), {
                open: from,
                close: to + 1,
                closer,
              }),
            );
            return true;
          }
          if (!pairsHere($from, text, charBefore($from))) return false;
          const tr = state.tr.insertText(text + closer, from);
          tr.setSelection(TextSelection.create(tr.doc, from + 1));
          view.dispatch(
            track(tr.scrollIntoView(), { open: from, close: from + 1, closer }),
          );
          return true;
        },
        handleKeyDown(view, event) {
          // Enter right before a ")" put in after `[text](url`: the link first,
          // then the new line, not the ")" carried down.
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !isImeKey(event, view)
          ) {
            const state = stateWithLiveSelection(view);
            const { from, empty } = state.selection;
            const pair = empty && pairClosingAt(state, from);
            if (!pair || pair.closer !== ")" || pair.orphan) return false;
            const tr = typedLinkEndingAt(state, from + 1);
            if (tr) view.dispatch(tr);
            return false;
          }
          if (
            event.key !== "Backspace" ||
            event.shiftKey ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            isImeKey(event, view)
          )
            return false;
          const state = stateWithLiveSelection(view);
          const { from, empty } = state.selection;
          if (!empty) return false;
          const pair = pairsOf(state).find(
            (p) => !p.orphan && p.open === from - 1 && p.close === from,
          );
          if (!pair) return false;
          view.dispatch(state.tr.delete(from - 1, from + 1));
          event.preventDefault();
          return true;
        },
        handleDOMEvents: {
          beforeinput(_view, event) {
            if (!options.enabled() || !isSmartQuote(event)) return false;
            event.preventDefault();
            return true;
          },
          compositionstart(view) {
            const { state } = view;
            const { from, to, empty, $from, $to } = state.selection;
            const pair = empty && pairClosingAt(state, from);
            const wraps =
              !empty &&
              state.selection instanceof TextSelection &&
              $from.sameParent($to) &&
              !isVerbatim($from);
            before = {
              closing: pair
                ? { pair, fromEnd: state.doc.content.size - from }
                : undefined,
              wrapped: wraps
                ? {
                    from,
                    content: state.doc.slice(from, to),
                    // An opener in place of the selection.
                    sizeAfter: state.doc.content.size - (to - from) + 1,
                  }
                : undefined,
            };
            return false;
          },
          compositionend(view, event) {
            const committed = event.data ?? "";
            const pending = before;
            before = {};
            afterComposition(() => {
              if (view.isDestroyed || !options.enabled()) return;
              pairAfterComposition(view, committed, pending);
            });
            return false;
          },
        },
      },
    });
  });
