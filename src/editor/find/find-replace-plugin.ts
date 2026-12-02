import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import { Mapping, StepMap } from "@milkdown/kit/prose/transform";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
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
import { textWithPositions, type TextPositions } from "../text-positions";
import { tellFind } from "./find-follow";

interface FindReplaceState extends FindState {
  /** Every match drawn alike, kept through edits: rebuilt whole, a long
   *  document's thousands of matches cost a keystroke a fifth of a second. */
  plain: DecorationSet;
  /** `plain` with the current match drawn as current. */
  decorations: DecorationSet;
}

export const findReplaceKey = new PluginKey<FindReplaceState>("find-replace");

/** The query's matches in the document's text, block by block. */
export function computeMatches(
  doc: ProseNode,
  query: string,
  caseSensitive: boolean,
  useRegex: boolean,
): { matches: FindReplaceMatch[]; error: boolean } {
  if (!query) return { matches: [], error: false };
  const regex = compileQuery(query, caseSensitive, useRegex);
  if (!regex) return { matches: [], error: true };
  return {
    matches: matchesBetween(doc, regex, 0, doc.content.size),
    error: false,
  };
}

/** The matches in the textblocks that reach into [from, to). */
function matchesBetween(
  doc: ProseNode,
  regex: RegExp,
  from: number,
  to: number,
): FindReplaceMatch[] {
  const matches: FindReplaceMatch[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    // Measured on the block itself: from the document's top, each block
    // would walk every block before it.
    const size = node.content.size;
    const { text, pos: posOf } = textWithPositions(node, 0, size);
    const start = pos + 1;
    // A match that reaches the block's end ends there.
    const at = (i: number) =>
      i < text.length ? start + posOf(i) : start + size;
    for (const m of matchesIn(text, regex, (a, b) => ({
      from: at(a),
      // The next character may sit outside an inline enclosure, past
      // node tokens that aren't matched.
      to: b > a ? at(b - 1) + 1 : at(a),
    })))
      matches.push(m);
    return false;
  });
  return matches;
}

const drawn = (match: FindReplaceMatch, active = false) =>
  Decoration.inline(match.from, match.to, {
    class: active ? "find-match find-match-active" : "find-match",
  });

/** When an edit changes more highlights than this, all are drawn anew. */
const MANY_CHANGED = 500;

/** Where a position's textblock starts (or ends): matches never cross one,
 *  so an edit is searched again a whole textblock at a time. */
const blockEdge = (doc: ProseNode, pos: number, end: boolean) => {
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return pos;
  return end ? $pos.after() : $pos.before();
};

/**
 * The search after an edit: the textblocks it changed searched again, the
 * rest of the matches (and their highlights) kept and moved by what it
 * added or removed, so a keystroke costs its own block, not the document.
 */
function followEdit(
  prev: FindReplaceState,
  tr: Transaction,
): { matches: FindReplaceMatch[]; error: boolean; plain: DecorationSet } {
  const regex = compileQuery(prev.query, prev.caseSensitive, prev.useRegex);
  if (!regex) return { matches: [], error: true, plain: DecorationSet.empty };
  const { before, doc } = tr;
  const start = before.content.findDiffStart(doc.content);
  if (start === null) return { ...prev, error: false };
  const end = before.content.findDiffEnd(doc.content)!;
  // As ProseMirror reads a DOM change: where the ends overlap (text
  // repeated about the edit), both are moved past the start.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  const shift = end.b - end.a;
  const from = blockEdge(doc, start, false);
  const to = blockEdge(doc, end.b + overlap, true);
  const toBefore = to - shift;
  const found = matchesBetween(doc, regex, from, to);
  const matches = [
    ...prev.matches.filter((m) => m.to <= from),
    ...found,
    ...prev.matches
      .filter((m) => m.from >= toBefore)
      .map((m) => ({ ...m, from: m.from + shift, to: m.to + shift })),
  ];
  // Adding to a set and taking from it look for each highlight's block
  // among all the blocks: a Replace All taking 35,000 away, or its undo
  // bringing them back, cost a quarter to half a second that way, against
  // a few milliseconds built whole.
  const stale = prev.plain.find(from, toBefore);
  if (found.length + stale.length > MANY_CHANGED)
    return {
      matches,
      error: false,
      plain: DecorationSet.create(
        doc,
        matches.map((m) => drawn(m)),
      ),
    };
  const moved = new Mapping([new StepMap([from, toBefore - from, to - from])]);
  const plain = prev.plain
    .remove(stale)
    .map(moved, doc)
    .add(
      doc,
      found.map((m) => drawn(m)),
    );
  return { matches, error: false, plain };
}

/** `plain` with the current match drawn over its own highlight. */
function withActive(
  plain: DecorationSet,
  doc: ProseNode,
  find: FindState,
): DecorationSet {
  const match = find.matches[find.activeIndex];
  if (!match) return plain;
  const own = plain
    .find(match.from, match.to)
    .filter((d) => d.from === match.from && d.to === match.to);
  return plain.remove(own).add(doc, [drawn(match, true)]);
}

/** The plugin itself, apart from the editor, for tests. */
export function findReplace(): Plugin<FindReplaceState> {
  return new Plugin<FindReplaceState>({
    key: findReplaceKey,
    state: {
      init: () => ({
        ...NO_FIND,
        plain: DecorationSet.empty,
        decorations: DecorationSet.empty,
      }),
      apply(tr, prev) {
        const meta = tr.getMeta(findReplaceKey) as FindMeta | undefined;
        let plain: DecorationSet | null = null;
        const next = nextFind(
          prev,
          meta,
          tr.docChanged,
          tr.selection.from,
          (q, cs, re) => {
            if (meta?.type === "search")
              return computeMatches(tr.doc, q, cs, re);
            const followed = followEdit(prev, tr);
            plain = followed.plain;
            return followed;
          },
        );
        if (next === prev) return prev;
        plain ??=
          meta?.type === "setActive"
            ? tr.docChanged
              ? prev.plain.map(tr.mapping, tr.doc)
              : prev.plain
            : DecorationSet.create(
                tr.doc,
                next.matches.map((m) => drawn(m)),
              );
        return {
          ...next,
          plain,
          decorations: withActive(plain, tr.doc, next),
        };
      },
    },
    props: {
      decorations(state) {
        return findReplaceKey.getState(state)?.decorations;
      },
    },
    view: () => ({
      update(view, before) {
        const find = findReplaceKey.getState(view.state);
        if (
          find &&
          view.state.doc !== before.doc &&
          find !== findReplaceKey.getState(before)
        )
          tellFind(view, find);
      },
    }),
  });
}

/**
 * Search/highlight engine for the find & replace bar in the rich editor,
 * driven by meta commands; inert until a query is set.
 */
export const findReplacePlugin = $prose(findReplace);

/** What `regex` captures at each of `matches` in `doc`: each block's text
 *  read once for the matches in it. */
export function capturedIn(
  doc: ProseNode,
  regex: RegExp,
  matches: readonly FindReplaceMatch[],
): (RegExpExecArray | null)[] {
  const capture = capturing(regex);
  let block: { from: number; to: number; text: TextPositions } | null = null;
  return matches.map(({ from }) => {
    if (!block || from < block.from || from > block.to) {
      const $from = doc.resolve(from);
      const start = $from.start();
      const end = start + $from.parent.content.size;
      block = {
        from: start,
        to: end,
        text: textWithPositions(doc, start, end),
      };
    }
    return capture(block.text.text, block.text.indexAt(from));
  });
}
