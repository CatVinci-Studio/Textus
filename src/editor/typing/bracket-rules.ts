import { TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import type { Slice } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterComposition, isImeKey } from "../../platform/utils/ime";
import { stateWithLiveSelection } from "../live-selection";
import { typedLinkEndingAt } from "../markdown/link-input-rule";
import {
  BRACKET_PAIRS,
  charAt,
  charBefore,
  isVerbatim,
  pairClosingAt,
  pairsHere,
  pairsOf,
  track,
  wrap,
  type Pair,
} from "./bracket-pairs";
import { LEAVE, type TypingGroup } from "./rule";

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

/** What stood at the caret when a composition began: the selection it
 *  replaces, and the closer a rule put in after the caret. */
interface BeforeComposition {
  wrapped?: { from: number; content: Slice; sizeAfter: number };
  /** WebKit takes the preedit out and puts the commit in, and a change of
   *  text next to the same text is read where it is furthest right: a
   *  committed `"` before the `"` put in reads as the put-in one taken out.
   *  A composition only changes what is before the caret, so the closer is
   *  known again by its distance from the document's end. */
  closing?: { pair: Pair; fromEnd: number };
}
const composing = new WeakMap<EditorView, BeforeComposition>();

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

  // The closer typed in front of one a rule put in: one closer. Or taken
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
export const BRACKET_RULES: TypingGroup = {
  name: "brackets",
  stage: "inline",
  writing: true,
  rules: [
    {
      name: "bracket: pairing off",
      on: "text",
      when: "brackets closing themselves is off in Settings",
      becomes: "the character as typed",
      run: ({ options }) => (options.autoCloseBrackets() ? false : LEAVE),
    },
    {
      name: "bracket: closer typed before the one put in",
      on: "text",
      when: 'the closer is typed right before the partner a rule put in ("(a|)")',
      becomes: "one closer, the caret after it",
      run: ({ view, from, to, text }) => {
        if (from !== to) return false;
        const { state } = view;
        const pair = pairClosingAt(state, from);
        if (!pair || pair.closer !== text) return false;
        // The typed closer goes in as usual, so the rules that act on it (a
        // typed link's ")", a wikilink's "]]") still see it.
        view.dispatch(state.tr.delete(from, from + text.length));
        return LEAVE;
      },
    },
    {
      name: "bracket: a character that opens nothing",
      on: "text",
      when: "the character is no opening bracket or quote",
      becomes: "the character as typed",
      run: ({ text }) => (BRACKET_PAIRS[text] ? false : LEAVE),
    },
    {
      name: "bracket: opener over a selection",
      on: "text",
      when: "an opener is typed over a selection in one block, not in code or a formula",
      becomes:
        "the selection, still selected, between the opener and its partner",
      run: ({ view, from, to, text }) => {
        if (from === to) return false;
        const { state } = view;
        const $from = state.doc.resolve(from);
        if (!$from.sameParent(state.doc.resolve(to)) || isVerbatim($from))
          return LEAVE;
        view.dispatch(
          track(wrap(state.tr, from, to, text), {
            open: from,
            close: to + 1,
            closer: BRACKET_PAIRS[text],
          }),
        );
        return true;
      },
    },
    {
      name: "bracket: opener",
      on: "text",
      when: "an opener is typed where nothing follows but space or punctuation: not before a word, in a web address, in code, nor an apostrophe after a word",
      becomes: 'the opener and its partner, the caret between ("(|)")',
      run: ({ view, from, text }) => {
        const { state } = view;
        const $from = state.doc.resolve(from);
        if (!pairsHere($from, text, charBefore($from))) return LEAVE;
        const closer = BRACKET_PAIRS[text];
        const tr = state.tr.insertText(text + closer, from);
        tr.setSelection(TextSelection.create(tr.doc, from + 1));
        view.dispatch(
          track(tr.scrollIntoView(), { open: from, close: from + 1, closer }),
        );
        return true;
      },
    },
    {
      name: "bracket: Enter before a link's put-in paren",
      on: "Enter",
      when: 'Enter right before the ")" put in after "[text](url"',
      becomes: "the link, then the new line: not the paren carried down",
      run: ({ view, event }) => {
        if (event.shiftKey || isImeKey(event, view)) return false;
        const state = stateWithLiveSelection(view);
        const { from, empty } = state.selection;
        const pair = empty && pairClosingAt(state, from);
        if (!pair || pair.closer !== ")" || pair.orphan) return false;
        const tr = typedLinkEndingAt(state, from + 1);
        if (tr) view.dispatch(tr);
        return false;
      },
    },
    {
      name: "bracket: Backspace in an empty pair",
      on: "Backspace",
      when: 'Backspace between an opener and the partner put in for it ("(|)")',
      becomes: "both gone",
      run: ({ view, event }) => {
        if (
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
    },
    {
      name: "bracket: smart quote over a typed quote",
      on: "replacement",
      when: "the system swaps a typed straight quote for a curly one after it was paired",
      becomes: "the quote as typed",
      run: ({ event, options }) => {
        if (!options.autoCloseBrackets() || !isSmartQuote(event)) return false;
        event.preventDefault();
        return true;
      },
    },
    {
      name: "bracket: composition begins",
      on: "compose",
      when: "an input method begins composing, over a selection or before a partner put in",
      becomes: "nothing yet: what stood there is remembered for its commit",
      run: ({ view }) => {
        const { state } = view;
        const { from, to, empty, $from, $to } = state.selection;
        const pair = empty && pairClosingAt(state, from);
        const wraps =
          !empty &&
          state.selection instanceof TextSelection &&
          $from.sameParent($to) &&
          !isVerbatim($from);
        composing.set(view, {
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
        });
      },
    },
    {
      name: "bracket: committed by an input method",
      on: "commit",
      when: "an input method committed a bracket or quote (（, 【, “)",
      becomes:
        "what typing it would have: its partner put in, stepped over, or the selection wrapped",
      run: ({ view, text, options }) => {
        const pending = composing.get(view) ?? {};
        composing.delete(view);
        afterComposition(() => {
          if (view.isDestroyed || !options.autoCloseBrackets()) return;
          pairAfterComposition(view, text, pending);
        });
      },
    },
  ],
};
