import { isolateHistory } from "@codemirror/commands";
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Transaction,
} from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import {
  capturing,
  compileQuery,
  matchesIn,
  nextFind,
  NO_FIND,
  type FindMeta,
  type FindReplaceMatch,
  type FindState,
} from "./find-query";
import type { FindBackend } from "./find-backend";
import { followFind, tellFind } from "./find-follow";

const findStep = StateEffect.define<FindMeta>();

const searchIn =
  (state: EditorState) =>
  (query: string, caseSensitive: boolean, useRegex: boolean) => {
    if (!query) return { matches: [], error: false };
    const regex = compileQuery(query, caseSensitive, useRegex);
    if (!regex) return { matches: [], error: true };
    return {
      matches: matchesBetween(state, regex, 0, state.doc.length),
      error: false,
    };
  };

/** The matches of `regex` in the text from `from` to `to`. */
const matchesBetween = (
  state: EditorState,
  regex: RegExp,
  from: number,
  to: number,
): FindReplaceMatch[] =>
  matchesIn(state.sliceDoc(from, to), regex, (start, end) => ({
    from: from + start,
    to: from + end,
  }));

const match = Decoration.mark({ class: "find-match" });
const active = Decoration.mark({ class: "find-match find-match-active" });

interface SourceFind extends FindState {
  /** Every match drawn alike, kept through edits: rebuilt whole, 100,000
   *  matches cost a keystroke 10 ms. */
  plain: DecorationSet;
  /** `plain` with the current match drawn as current. */
  shown: DecorationSet;
}

const NO_SOURCE_FIND: SourceFind = {
  ...NO_FIND,
  plain: Decoration.none,
  shown: Decoration.none,
};

const drawAll = (matches: readonly FindReplaceMatch[]) =>
  Decoration.set(
    matches.filter((m) => m.to > m.from).map((m) => match.range(m.from, m.to)),
  );

/** Past this many changes at once, the highlights are drawn anew. */
const MANY_CHANGES = 64;

/**
 * The search after an edit, for a query that can't reach past a line (a
 * literal one without a line break): the lines the edit changed searched
 * again, the rest of the matches and their highlights kept and moved, so
 * a keystroke costs its lines, not the document. A regex can span lines
 * (`\s`, `[^]`), so it searches everything again.
 */
function followEdit(
  prev: SourceFind,
  tr: Transaction,
): { matches: FindReplaceMatch[]; error: boolean; plain: DecorationSet } {
  const { query, caseSensitive, useRegex } = prev;
  if (useRegex || query.includes("\n")) {
    const found = searchIn(tr.state)(query, caseSensitive, useRegex);
    return { ...found, plain: drawAll(found.matches) };
  }
  const regex = compileQuery(query, caseSensitive, false)!;
  let fromA = Infinity;
  let toA = -Infinity;
  let toB = -Infinity;
  let count = 0;
  tr.changes.iterChangedRanges((a, b, _c, d) => {
    fromA = Math.min(fromA, a);
    toA = Math.max(toA, b);
    toB = Math.max(toB, d);
    count++;
  });
  // The text before the first change and after the last is the same in
  // both documents, so are the lines' edges there.
  const from = tr.startState.doc.lineAt(fromA).from;
  const oldTo = tr.startState.doc.lineAt(toA).to;
  const to = tr.state.doc.lineAt(toB).to;
  const shift = to - oldTo;
  const found = matchesBetween(tr.state, regex, from, to);
  const matches = [
    ...prev.matches.filter((m) => m.from < from),
    ...found,
    ...prev.matches
      .filter((m) => m.from > oldTo)
      .map((m) => ({ ...m, from: m.from + shift, to: m.to + shift })),
  ];
  // Mapping a highlight walks the changes from the first: a Replace All of
  // 35,000 would cost seconds that way, against milliseconds drawn anew.
  if (count > MANY_CHANGES)
    return { matches, error: false, plain: drawAll(matches) };
  const plain = prev.plain.map(tr.changes).update({
    filter: () => false,
    filterFrom: from,
    filterTo: to,
    add: found.map((m) => match.range(m.from, m.to)),
  });
  return { matches, error: false, plain };
}

/** `plain` with the current match drawn over its own highlight. */
function withActive(plain: DecorationSet, find: FindState): DecorationSet {
  const current = find.matches[find.activeIndex];
  if (!current || current.to === current.from) return plain;
  return plain.update({
    filter: (from, to) => from !== current.from || to !== current.to,
    filterFrom: current.from,
    filterTo: current.to,
    add: [active.range(current.from, current.to)],
  });
}

/** The source's search, kept as the rich document's is: the same steps,
 *  the same highlights. */
const findField = StateField.define<SourceFind>({
  create: () => NO_SOURCE_FIND,
  update(prev, tr) {
    const caret = tr.state.selection.main.from;
    let next: FindState = prev;
    let searched = false;
    for (const effect of tr.effects)
      if (effect.is(findStep)) {
        next = nextFind(next, effect.value, false, caret, searchIn(tr.state));
        searched ||= effect.value.type !== "setActive";
      }
    let plain: DecorationSet | null = null;
    if (next === prev && tr.docChanged)
      next = nextFind(prev, undefined, true, caret, () => {
        const followed = followEdit(prev, tr);
        plain = followed.plain;
        return followed;
      });
    if (next === prev) return prev;
    plain ??= searched
      ? drawAll(next.matches)
      : tr.docChanged
        ? prev.plain.map(tr.changes)
        : prev.plain;
    return { ...next, plain, shown: withActive(plain, next) };
  },
  provide: (field) => EditorView.decorations.from(field, (find) => find.shown),
});

/** What a source editor needs for the find bar: its search, and the bar
 *  told when an edit changes it. */
export const sourceFind: Extension = [
  findField,
  EditorView.updateListener.of((update) => {
    const find = update.state.field(findField, false);
    if (
      find &&
      update.docChanged &&
      find !== update.startState.field(findField, false)
    )
      tellFind(update.view, find);
  }),
];

/** The find bar on a document's source; `viewOf` gives its view once
 *  made (null before, and nothing is done then). */
export function cmFind(viewOf: () => EditorView | null): FindBackend {
  const state = () => viewOf()?.state.field(findField, false) ?? NO_FIND;
  const on = (fn: (view: EditorView) => void) => {
    const view = viewOf();
    if (view) fn(view);
  };
  return {
    apply: (meta) => {
      on((view) => view.dispatch({ effects: findStep.of(meta) }));
      return state();
    },
    state,
    captured: (matches) => {
      const view = viewOf();
      const { query, caseSensitive, useRegex } = state();
      const regex = view && compileQuery(query, caseSensitive, useRegex);
      if (!view || !regex) return matches.map(() => null);
      // The whole text once, as the search reads it.
      const text = view.state.doc.toString();
      const capture = capturing(regex);
      return matches.map(({ from }) => capture(text, from));
    },
    replace: (edits) =>
      on((view) => {
        // A read-only document: CodeMirror refuses typing, not this.
        if (view.state.readOnly) return;
        view.dispatch({
          changes: edits.map(({ from, to, text }) => ({
            from,
            to,
            insert: text,
          })),
          annotations: isolateHistory.of("full"),
          userEvent: "input.replace",
        });
        view.focus();
      }),
    clear: (select, focus) =>
      on((view) => {
        view.dispatch({
          effects: findStep.of({ type: "clear" }),
          selection: select
            ? { anchor: select.from, head: select.to }
            : undefined,
        });
        if (focus) view.focus();
      }),
    selectedText: () => {
      const view = viewOf();
      if (!view) return "";
      const { from, to } = view.state.selection.main;
      return view.state.sliceDoc(from, to);
    },
    reveal: (m) =>
      on((view) =>
        view.dispatch({
          effects: EditorView.scrollIntoView(m.from, { y: "center" }),
        }),
      ),
    focus: () => on((view) => view.focus()),
    contains: (el) => !!viewOf()?.dom.contains(el),
    follow: (listener) => followFind(viewOf, listener),
  };
}
