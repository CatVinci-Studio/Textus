import type { EditorState } from "@milkdown/kit/prose/state";
import {
  Decoration,
  DecorationSet,
  type EditorView,
} from "@milkdown/kit/prose/view";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { afterComposition, isImeKey } from "../../platform/utils/ime";
import { caretAt, stateWithLiveSelection } from "../live-selection";
import { fenceLineToBlock } from "../markdown/fence-line";
import { redirectMisattributedInput } from "../marks/misread-input";
import { hasPendingRunOpen, literalTextBefore } from "../marks/delimiter-runs";
import {
  codeFenceLanguage,
  convertRunClosedBeforeCaret,
  lineStartStars,
  paragraphToBulletItem,
  paragraphToRule,
} from "../marks/md-span-blocks";
import {
  ONLY_CLOSERS,
  SPECS,
  SUBSCRIPT,
  SUPERSCRIPT,
  closeOpenRun,
  closeTightRun,
  backtickInCode,
  closeUnderscoreRun,
  innerStart,
  isEmptyShell,
  openRunBeforeContent,
  pairsIn,
  runsHoldAtoms,
  spanNode,
  threeLiteral,
  unglueSuperscript,
  upgradeRung,
} from "../marks/md-span-runs";
import { codeEnds, isCodeSpan } from "../marks/code-source";
import { atSpanEnd, delimOf, isSpan, isSpanShell } from "../marks/span-source";
import { LEAVE, type Pressed, type Typed, type TypingGroup } from "./rule";

/**
 * After a typed delimiter steps out of a filled span, the rest of its
 * closing run is still coming: the second "*" of a hand-typed "**bold**"
 * must be swallowed too. Remembered per view until the next keystroke.
 */
interface PendingCloser {
  doc: ProseNode;
  pos: number;
  char: string;
  remaining: number;
}
const pendingClosers = new WeakMap<EditorView, PendingCloser>();

function swallowPendingCloser({ view, from, text }: Typed): boolean {
  const pending = pendingClosers.get(view);
  if (!pending) return false;
  pendingClosers.delete(view);
  if (
    pending.doc !== view.state.doc ||
    pending.pos !== from ||
    pending.char !== text ||
    pending.remaining <= 0
  )
    return false;
  if (pending.remaining > 1)
    pendingClosers.set(view, { ...pending, remaining: pending.remaining - 1 });
  // Nothing to change, but the caret may have been normalized elsewhere.
  if (view.state.selection.from !== from)
    view.dispatch(caretAt(view.state.tr, from));
  return true;
}

/** The mark a typed character is the delimiter of, and where it lands.
 *  Asked only by the rules after "a character that is no mark's". */
function markAt({ view, from, text }: Typed) {
  const spec = SPECS.find((s) => s.char === text)!;
  const { state } = view;
  const $pos = state.doc.resolve(from);
  const parent = $pos.parent;
  const own = (node: ProseNode | null | undefined) =>
    !!node &&
    node.type.name === spec.nodeType &&
    (spec.nodeType !== "md_span" || node.attrs.delim === spec.char);
  return { spec, state, $pos, parent, own };
}

/** The text before the caret that is still as typed, for the run a typed
 *  delimiter may close. */
function before(typed: Typed) {
  const { spec, $pos } = markAt(typed);
  return literalTextBefore($pos, runsHoldAtoms(spec));
}

/** The caret alone at the end of a paragraph that is a typed fence, or
 *  three stars: what Enter acts on. */
function lineEnd({ view, event }: Pressed) {
  if (isImeKey(event, view)) return null;
  const state = stateWithLiveSelection(view);
  return state.selection.empty ? state : null;
}

/**
 * Bold, italic, strikethrough, highlight, sub- and superscript and inline
 * code, typed by their delimiters: an empty shell opened, its rung raised,
 * the span stepped out of, or an unclosed run converted by its closer.
 */
export const MARK_RULES: TypingGroup = {
  name: "marks",
  stage: "inline",
  writing: false,
  rules: [
    {
      name: "mark: typed over a selection",
      on: "text",
      when: "text is selected",
      becomes: "the typed character in its place, as any text",
      run: ({ from, to }) => (from !== to ? LEAVE : false),
    },
    {
      name: "mark: typed at an edge",
      on: "text",
      when: "the engine put the caret on the wrong side of the edge of a span, a formula or a link",
      becomes: "the character where the caret was drawn",
      run: ({ view, from, to, text }) =>
        redirectMisattributedInput(view, from, to, text),
    },
    {
      name: "mark: rest of a closing run",
      on: "text",
      when: 'a typed delimiter just stepped out of a span of a longer run ("**bold*|")',
      becomes: "nothing more: the rest of the closing run is the span's own",
      run: swallowPendingCloser,
    },
    {
      name: "mark: after a superscript",
      on: "text",
      when: "a character is typed right after a superscript it can't be part of",
      becomes: "the character outside the superscript",
      run: ({ view, from, text }) => unglueSuperscript(view, from, text),
    },
    {
      name: "mark: star and space at a line's start",
      on: "text",
      when: 'a space after "*" (or "***") alone at a paragraph\'s start',
      becomes: "a bullet item (a rule for three)",
      run: ({ view, from, text }) => {
        if (text !== " ") return false;
        const stars = lineStartStars(view.state.doc.resolve(from));
        const tr =
          stars?.rung === 1
            ? paragraphToBulletItem(view.state, stars.paragraphPos)
            : stars?.rung === 3
              ? paragraphToRule(view.state, stars.paragraphPos)
              : null;
        if (!tr) return false;
        view.dispatch(tr);
        return true;
      },
    },
    {
      name: "mark: space in an empty shell",
      on: "text",
      when: 'a space typed in a shell just opened ("a *| b")',
      becomes:
        "the delimiter as text and the space: a space can't start what a mark encloses",
      run: ({ view, from, text }) => {
        if (text !== " ") return false;
        const $pos = view.state.doc.resolve(from);
        const shell = $pos.parent;
        if (
          !isSpan(shell) ||
          !isSpanShell(shell) ||
          !/^[*_~=]$/.test(shell.attrs.delim as string)
        )
          return false;
        const run = delimOf(shell.attrs);
        const start = $pos.before();
        const literal = view.state.tr.replaceWith(
          start,
          $pos.after(),
          view.state.schema.text(`${run} `),
        );
        view.dispatch(caretAt(literal, start + run.length + 1));
        return true;
      },
    },
    {
      name: "mark: closing underscore",
      on: "text",
      when: 'a "_" closing a run of text opened by "_" or "__"',
      becomes: "the run in italics or bold; else the underscore as text",
      run: ({ view, from, to, text }) => {
        if (text !== "_") return false;
        const run = literalTextBefore(view.state.doc.resolve(from), true);
        return closeUnderscoreRun(view, run.text, run.from, to) || LEAVE;
      },
    },
    {
      name: "mark: closing caret",
      on: "text",
      when: 'a "^" closing a run opened by "^" with no space in it',
      becomes: "the run as superscript; else the caret as text",
      run: ({ view, from, to, text }) => {
        if (text !== "^") return false;
        const run = literalTextBefore(view.state.doc.resolve(from), true);
        return (
          closeTightRun(view, SUPERSCRIPT, run.text, run.from, to) || LEAVE
        );
      },
    },
    {
      name: "mark: a character that is no mark's",
      on: "text",
      when: "the character is no delimiter (* ~ = `)",
      becomes: "the character as typed",
      run: ({ text }) => (SPECS.some((s) => s.char === text) ? false : LEAVE),
    },
    {
      name: "mark: delimiter inside its own span",
      on: "text",
      when: "the delimiter is typed inside a span of its own kind, not at its end",
      becomes: "the delimiter as text",
      run: (typed) => {
        const { state, $pos, parent, own } = markAt(typed);
        if (!own(parent)) return false;
        if (!isCodeSpan(parent)) return atSpanEnd($pos) ? false : LEAVE;
        // Code holds its backticks: its end is where the closing ones start.
        const source = parent.textContent;
        if ($pos.parentOffset >= source.length - codeEnds(source).close)
          return false;
        const tr = backtickInCode(state, $pos);
        if (!tr) return LEAVE;
        typed.view.dispatch(tr);
        return true;
      },
    },
    {
      name: "mark: delimiter again in an empty shell",
      on: "text",
      when: 'the delimiter is typed again in the empty shell it opened ("*|*")',
      becomes:
        'the next rung ("**|**"); three of one that has no third rung, or a second backtick, as text',
      run: (typed) => {
        const { spec, state, $pos, parent, own } = markAt(typed);
        if (!own(parent) || !isEmptyShell(parent)) return false;
        const nodeStart = $pos.before($pos.depth);
        const tr =
          spec.nodeType === "md_span" &&
          upgradeRung(state, nodeStart, parent, spec);
        // A code span, or "****": the character as the shell's text.
        const next = tr || threeLiteral(state, nodeStart, parent, spec);
        if (!next) return LEAVE;
        typed.view.dispatch(next);
        return true;
      },
    },
    {
      name: "mark: closing delimiter at a span's end",
      on: "text",
      when: 'the delimiter is typed at the end of a filled span of its kind ("*it|*")',
      becomes: "the caret after the span, the rest of its closing run expected",
      run: (typed) => {
        const { spec, state, $pos, parent, own } = markAt(typed);
        if (!own(parent)) return false;
        const { view } = typed;
        const nodeEnd = $pos.before($pos.depth) + parent.nodeSize;
        view.dispatch(caretAt(state.tr, nodeEnd));
        const rung =
          spec.nodeType === "md_span"
            ? ((parent.attrs.rung as number) ?? spec.minRung)
            : 1;
        if (rung > 1)
          pendingClosers.set(view, {
            doc: view.state.doc,
            pos: nodeEnd,
            char: spec.char,
            remaining: rung - 1,
          });
        return true;
      },
    },
    {
      name: "mark: delimiter after an empty shell",
      on: "text",
      when: "the engine moved the caret out of an empty shell, and its delimiter is typed again",
      becomes: "as in the shell: the next rung, the caret back inside",
      run: (typed) => {
        const { spec, state, $pos, own } = markAt(typed);
        const shell = $pos.nodeBefore;
        if (!shell || !own(shell) || !isEmptyShell(shell)) return false;
        const { view, from } = typed;
        const nodeStart = from - shell.nodeSize;
        if (spec.nodeType === "md_span") {
          const tr = upgradeRung(state, nodeStart, shell, spec);
          if (tr) {
            view.dispatch(tr);
            return true;
          }
          const run = threeLiteral(state, nodeStart, shell, spec);
          if (!run) return LEAVE;
          view.dispatch(run);
          return true;
        }
        // Code span: the second "`" becomes the shell's literal content (the
        // "```" fence state).
        const tr = state.tr.insertText(spec.char, nodeStart + 2);
        view.dispatch(caretAt(tr, nodeStart + 3));
        return true;
      },
    },
    {
      name: "mark: where marks aren't read",
      on: "text",
      when: "the text takes no marks of this kind (code, a formula, a link's address)",
      becomes: "the delimiter as text",
      run: (typed) => {
        const { spec, parent } = markAt(typed);
        return pairsIn(parent, spec) ? false : LEAVE;
      },
    },
    {
      name: "mark: closing an open run",
      on: "text",
      when: 'the delimiter completes the closing run of text opened by the same run ("**bold*|")',
      becomes: "the text between as a span of that mark",
      run: (typed) => {
        const { spec } = markAt(typed);
        const run = before(typed);
        return closeOpenRun(typed.view, spec, run.text, run.from, typed.to);
      },
    },
    {
      name: "mark: a longer run still closing",
      on: "text",
      when: 'a longer opening run still waits for its closers ("**hello*|")',
      becomes: "the delimiter as text, so the closer can be built up",
      run: (typed) => {
        const { spec } = markAt(typed);
        return hasPendingRunOpen(
          before(typed).text,
          spec.char,
          spec.minRung,
          spec.maxRung,
        )
          ? LEAVE
          : false;
      },
    },
    {
      name: "mark: one tilde closing a subscript",
      on: "text",
      when: 'a "~" closing "H~2" where the file reads one tilde as a subscript',
      becomes: "the run as subscript",
      run: (typed) => {
        const { spec } = markAt(typed);
        const mode = typed.options.singleTilde();
        if (spec.char !== "~" || mode === "text") return false;
        const run = before(typed);
        return closeTightRun(
          typed.view,
          SUBSCRIPT,
          run.text,
          run.from,
          typed.to,
          {
            strict: mode === "subscript",
          },
        );
      },
    },
    {
      name: "mark: opening before content",
      on: "text",
      when: "the delimiter is typed right before content its closing run already follows",
      becomes: "that content as a span of the mark",
      run: (typed) => {
        const { spec } = markAt(typed);
        return openRunBeforeContent(
          typed.view,
          spec,
          before(typed).text,
          typed.to,
          false,
        );
      },
    },
    {
      name: "mark: opening an empty shell",
      on: "text",
      when: 'a "*" or "`" at the end of its text (closers put in by a bracket don\'t count), with marks closing themselves in Settings',
      becomes:
        'an empty shell, the caret inside ("*|*"); "~~" and "==" stay as typed until their closing pair',
      run: (typed) => {
        const { spec, state, $pos, parent } = markAt(typed);
        // With content after the caret, never an empty shell mid-text.
        // Closers don't count: "(**" should open bold inside the paired ")".
        // In a span, up to its closing delimiter.
        const end = isSpan(parent)
          ? parent.content.size - delimOf(parent.attrs).length
          : parent.content.size;
        const rest = parent.textBetween(
          $pos.parentOffset,
          Math.max($pos.parentOffset, end),
          "",
          "￼",
        );
        if (rest && !ONLY_CLOSERS.test(rest)) return LEAVE;
        if (!typed.options.autoCloseMarks()) return LEAVE;
        // "~~|~~" would read as four tildes from two keys.
        if (spec.minRung !== 1) return LEAVE;
        const node = spanNode(state.schema, spec, 1);
        const tr = state.tr.replaceWith(typed.from, typed.to, node);
        typed.view.dispatch(caretAt(tr, typed.from + innerStart(node)));
        return true;
      },
    },
    {
      name: "mark: run closed by an input method",
      on: "commit",
      when: "an input method committed the delimiter that closes a run",
      becomes: "the run as its span, as when the delimiter is typed",
      run: ({ view, text }) =>
        afterComposition(() => {
          if (!view.isDestroyed) convertRunClosedBeforeCaret(view, text);
        }),
    },
    {
      name: "mark: Enter after three stars",
      on: "Enter",
      when: 'the paragraph is "***" alone',
      becomes: "a rule",
      run: (pressed) => {
        const state = lineEnd(pressed);
        if (!state) return LEAVE;
        const stars = lineStartStars(state.selection.$from);
        const rule =
          stars?.rung === 3 && paragraphToRule(state, stars.paragraphPos);
        if (!rule) return false;
        pressed.view.dispatch(rule.scrollIntoView());
        pressed.event.preventDefault();
        return true;
      },
    },
    {
      name: "mark: Enter after a typed fence",
      on: "Enter",
      when: 'the paragraph is a just-typed "```" or "```js", the caret at its end',
      becomes: "a code block in that language",
      run: (pressed) => {
        const state = lineEnd(pressed);
        if (!state) return LEAVE;
        const { $from } = state.selection;
        const parent = $from.parent;
        if (parent.type.name !== "paragraph") return false;
        // The fence must be what was just typed.
        if ($from.parentOffset !== parent.content.size) return false;
        const language = codeFenceLanguage(parent);
        const codeBlock = state.schema.nodes.code_block;
        if (language === null || !codeBlock) return false;
        pressed.view.dispatch(
          fenceLineToBlock(state, $from.before(), codeBlock, { language }),
        );
        pressed.event.preventDefault();
        return true;
      },
    },
  ],
};

/** The backtick between "```" on a line of its own is the fence, waiting
 *  for a language, not code: drawn as plain text (.is-fence). */
export function fenceDecoration(state: EditorState): DecorationSet | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const block = $from.node(depth);
    if (!block.isTextblock) continue;
    if (block.type.name !== "paragraph" || codeFenceLanguage(block) === null)
      return null;
    const first = block.firstChild;
    if (first?.type.name !== "md_code_span") return null;
    const start = $from.start(depth);
    return DecorationSet.create(state.doc, [
      Decoration.node(start, start + first.nodeSize, { class: "is-fence" }),
    ]);
  }
  return null;
}
