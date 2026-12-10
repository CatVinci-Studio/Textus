import type { EditorState } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { isImeKey } from "../../platform/utils/ime";
import { caretAt, stateWithLiveSelection } from "../live-selection";
import { fenceLineToBlock } from "../markdown/fence-line";
import {
  findRunClose,
  findRunOpen,
  literalTextAfter,
  literalTextBefore,
} from "../marks/delimiter-runs";
import {
  isInlineMath,
  isMathShell,
  makeMath,
  mathDelims,
  mathEnds,
  mathValue,
} from "../math/math-source";
import { LEAVE, type Pressed, type Typed, type TypingGroup } from "./rule";

const DOLLAR = "$";

/** The paragraph shapes that mean "the user typed $$". */
function isMathFenceLine(paragraph: ProseNode): boolean {
  if (paragraph.childCount === 1 && paragraph.child(0).isText)
    return paragraph.child(0).text === "$$";
  if (paragraph.childCount < 1 || paragraph.childCount > 2) return false;
  for (let i = 0; i < paragraph.childCount; i++) {
    const child = paragraph.child(i);
    if (!isMathShell(child)) return false;
  }
  return true;
}

/**
 * Turns the math_inline node at `nodeStart` back into the literal text it
 * was typed as, then `suffix`. The caret lands after it all, or
 * `caretOffset` characters into the source.
 */
function unwrapInlineMath(
  state: EditorState,
  nodeStart: number,
  suffix: string,
  caretOffset?: number,
) {
  const node = state.doc.nodeAt(nodeStart)!;
  const { open } = mathDelims(node.attrs.delimiter as string);
  const literal = open + mathValue(node) + suffix;
  const tr = state.tr.replaceWith(
    nodeStart,
    nodeStart + node.nodeSize,
    state.schema.text(literal),
  );
  return caretAt(
    tr,
    nodeStart +
      (caretOffset === undefined
        ? literal.length
        : Math.min(caretOffset, literal.length)),
  );
}

/** A price: the digits of "$5", "$4.99", "$1,000" before a space. */
const PRICE = /^\d[\d.,]*$/;

/** Where a typed character lands, as the formula rules read it. */
function at({ view, from }: Typed) {
  const { state } = view;
  const $pos = state.doc.resolve(from);
  const parent = $pos.parent;
  const inMath =
    parent.type.name === "math_inline" || parent.type.name === "math_block";
  // In an inline formula, where what it holds ends: before its closer.
  const ends = isInlineMath(parent) ? mathEnds(parent) : null;
  const atEnd =
    $pos.parentOffset === parent.content.size - (ends ? ends.close : 0);
  return { state, $pos, parent, inMath, atEnd };
}

/** The caret alone, as Enter finds it; null for an input method's Enter or
 *  a selection. */
function caretOf({ view, event }: Pressed) {
  if (isImeKey(event, view)) return null;
  const state = stateWithLiveSelection(view);
  return state.selection.empty ? state : null;
}

/**
 * What typing "$" does, like auto-closed brackets on math_inline nodes:
 * outside math it opens an empty node (or converts a literal "$..." run
 * before the caret); at the end of a node it closes it, an empty one
 * reverting to literal "$$"; elsewhere in math it is literal. Dollar
 * amounts stay text, by Pandoc's rule as when a file opens. Enter on an
 * empty pair alone on its line makes a math_block.
 */
export const MATH_RULES: TypingGroup = {
  name: "formulas",
  stage: "inline",
  writing: true,
  rules: [
    {
      name: "formula: typed over a selection",
      on: "text",
      when: "text is selected",
      becomes: "the typed character in its place, as any text",
      run: ({ from, to }) => (from !== to ? LEAVE : false),
    },
    {
      name: "formula: space after a price",
      on: "text",
      when: 'a space right after "$5" (digits, the caret at the formula\'s end)',
      becomes: 'the "$" back as text: a price, not a formula',
      run: (typed) => {
        const { state, $pos, parent, atEnd } = at(typed);
        if (
          typed.text === DOLLAR ||
          parent.type.name !== "math_inline" ||
          !/^\s+$/.test(typed.text) ||
          !atEnd ||
          !PRICE.test(mathValue(parent))
        )
          return false;
        typed.view.dispatch(
          unwrapInlineMath(state, $pos.before($pos.depth), typed.text),
        );
        return true;
      },
    },
    {
      name: "formula: digit after a formula",
      on: "text",
      when: 'a digit right after a formula ("$...$1")',
      becomes: "the formula back as text: its closing $ was a price's",
      run: (typed) => {
        const { state, $pos, parent } = at(typed);
        const before = $pos.nodeBefore;
        if (
          typed.text === DOLLAR ||
          !/^\d/.test(typed.text) ||
          !parent.isTextblock ||
          parent.type.spec.code ||
          before?.type.name !== "math_inline" ||
          !mathEnds(before) ||
          isMathShell(before)
        )
          return false;
        typed.view.dispatch(
          unwrapInlineMath(
            state,
            typed.from - before.nodeSize,
            DOLLAR + typed.text,
          ),
        );
        return true;
      },
    },
    {
      name: "formula: a character that is no dollar",
      on: "text",
      when: 'the character is not "$"',
      becomes: "the character as typed",
      run: ({ text }) => (text === DOLLAR ? false : LEAVE),
    },
    {
      name: "formula: dollar inside a formula",
      on: "text",
      when: 'a "$" typed in a formula, not at its end',
      becomes: "the dollar as the formula's own text",
      run: (typed) => {
        const { inMath, atEnd } = at(typed);
        return inMath && !atEnd ? LEAVE : false;
      },
    },
    {
      name: "formula: closing dollar after a space",
      on: "text",
      when: 'the closing "$" of an inline formula that starts or ends with a space ("$4) and $")',
      becomes: "the pair as text: by Pandoc's rule no formula",
      run: (typed) => {
        const { state, $pos, parent, inMath } = at(typed);
        if (
          !inMath ||
          parent.type.name !== "math_inline" ||
          !/^\s|\s$/.test(mathValue(parent))
        )
          return false;
        typed.view.dispatch(
          unwrapInlineMath(state, $pos.before($pos.depth), "$"),
        );
        return true;
      },
    },
    {
      name: "formula: closing dollar",
      on: "text",
      when: 'a "$" at the end of a formula',
      becomes:
        'the caret after the formula; an empty pair closed at once is "$$" as text',
      run: (typed) => {
        const { state, $pos, parent, inMath } = at(typed);
        if (!inMath) return false;
        const nodeStart = $pos.before($pos.depth);
        const nodeEnd = nodeStart + parent.nodeSize;
        if (parent.content.size === 0 || isMathShell(parent)) {
          const tr = state.tr.replaceWith(
            nodeStart,
            nodeEnd,
            state.schema.text("$$"),
          );
          typed.view.dispatch(caretAt(tr, nodeStart + 2));
          return true;
        }
        typed.view.dispatch(caretAt(state.tr, nodeEnd));
        return true;
      },
    },
    {
      name: "formula: dollar after an empty pair",
      on: "text",
      when: 'the engine moved the caret out of an empty pair, and "$" is typed',
      becomes: 'as in the pair: "$$" as text',
      run: (typed) => {
        const { state, $pos } = at(typed);
        const before = $pos.nodeBefore;
        if (!isMathShell(before)) return false;
        const nodeStart = typed.from - before!.nodeSize;
        const tr = state.tr.replaceWith(
          nodeStart,
          typed.from,
          state.schema.text("$$"),
        );
        typed.view.dispatch(caretAt(tr, nodeStart + 2));
        return true;
      },
    },
    {
      name: "formula: where formulas aren't read",
      on: "text",
      when: 'a "$" in code',
      becomes: "the dollar as text",
      run: (typed) => {
        const { parent } = at(typed);
        return !parent.isTextblock || parent.type.spec.code ? LEAVE : false;
      },
    },
    {
      name: "formula: dollar closing typed text",
      on: "text",
      when: 'a "$" after text an earlier "$" opens ("$x^2|")',
      becomes: "that text as a formula, the caret after it",
      run: (typed) => {
        const { state, $pos } = at(typed);
        const { text: textBefore, from: runStart } = literalTextBefore($pos);
        const open = findRunOpen(textBefore, DOLLAR, 1);
        if (!open) return false;
        const node = makeMath(state.schema.nodes.math_inline, open.value);
        const absOpen = runStart + open.openIdx;
        const tr = state.tr.replaceWith(absOpen, typed.to, node);
        typed.view.dispatch(caretAt(tr, absOpen + node.nodeSize));
        return true;
      },
    },
    {
      name: "formula: dollar before closed text",
      on: "text",
      when: 'a "$" in front of text whose closing "$" is already ahead ("|x^2$")',
      becomes: "that text as a formula, the caret at its start",
      run: (typed) => {
        const { state, $pos } = at(typed);
        const { text: textBefore } = literalTextBefore($pos);
        const { text: textAfter } = literalTextAfter($pos);
        const close = findRunClose(textBefore, textAfter, DOLLAR, 1);
        if (!close) return false;
        const node = makeMath(
          state.schema.nodes.math_inline,
          textAfter.slice(0, close.valueLen),
        );
        const tr = state.tr.replaceWith(
          typed.from,
          typed.to + close.valueLen + 1,
          node,
        );
        typed.view.dispatch(caretAt(tr, typed.from + 2));
        return true;
      },
    },
    {
      name: "formula: opening dollar",
      on: "text",
      when: 'a "$" at the end of its text',
      becomes:
        'an empty formula, the caret inside ("$|$"); with text after the caret, the dollar as text',
      run: (typed) => {
        const { state, $pos, parent } = at(typed);
        if ($pos.parentOffset !== parent.content.size) return LEAVE;
        const tr = state.tr.replaceWith(
          typed.from,
          typed.to,
          makeMath(state.schema.nodes.math_inline),
        );
        typed.view.dispatch(caretAt(tr, typed.from + 2));
        return true;
      },
    },
    {
      name: "formula: Enter after typed $$",
      on: "Enter",
      when: 'the paragraph is a typed "$$" alone (or the empty pairs it left), the caret at its end',
      becomes: "a formula block",
      run: (pressed) => {
        const state = caretOf(pressed);
        if (!state) return LEAVE;
        const { $from } = state.selection;
        const parent = $from.parent;
        if (
          parent.type.name !== "paragraph" ||
          $from.parentOffset !== parent.content.size ||
          !isMathFenceLine(parent)
        )
          return false;
        pressed.view.dispatch(
          fenceLineToBlock(
            state,
            $from.before(),
            state.schema.nodes.math_block,
          ),
        );
        pressed.event.preventDefault();
        return true;
      },
    },
    {
      name: "formula: Enter in a formula never closed",
      on: "Enter",
      when: 'Enter inside an inline formula with text in it ("costs $5.|")',
      becomes: 'the "$" back as text; Enter then splits the line as usual',
      run: (pressed) => {
        const state = caretOf(pressed);
        if (!state) return LEAVE;
        const { $from } = state.selection;
        const parent = $from.parent;
        if (parent.type.name !== "math_inline") return LEAVE;
        if (isMathShell(parent)) return false;
        pressed.view.dispatch(
          unwrapInlineMath(
            state,
            $from.before($from.depth),
            "",
            $from.parentOffset,
          ),
        );
        return LEAVE;
      },
    },
    {
      name: "formula: Enter in an empty pair",
      on: "Enter",
      when: "Enter in an empty pair that is all its line holds",
      becomes: "a formula block",
      run: (pressed) => {
        const state = caretOf(pressed);
        if (!state) return LEAVE;
        const { $from } = state.selection;
        const paragraphDepth = $from.depth - 1;
        // Only when the line holds nothing but the typed "$$", so a stray
        // empty pair on a longer line can't take Enter.
        if (!isMathFenceLine($from.node(paragraphDepth))) return false;
        pressed.view.dispatch(
          fenceLineToBlock(
            state,
            $from.before(paragraphDepth),
            state.schema.nodes.math_block,
          ),
        );
        pressed.event.preventDefault();
        return true;
      },
    },
  ],
};
