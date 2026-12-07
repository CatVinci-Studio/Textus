import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import {
  capturedIn,
  computeMatches,
  findReplace,
  findReplaceKey,
} from "./find-replace-plugin";
import { compileQuery, expandReplacement } from "./find-query";
import { standIn } from "../../platform/utils/stand-in";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*" },
    md_span: { content: "inline*", inline: true, group: "inline" },
    text: { group: "inline" },
  },
});
const span = (text: string) => schema.node("md_span", null, schema.text(text));
const doc = schema.node(
  "doc",
  null,
  schema.node("paragraph", null, [
    schema.text("before"),
    span("bold"),
    schema.text("after"),
  ]),
);

describe("search across inline enclosure boundaries", () => {
  it.each(["before", "bold", "after"])(
    "replaces %s without consuming neighboring node tokens",
    (query) => {
      const { matches } = computeMatches(doc, query, false, false);
      expect(matches).toHaveLength(1);
      const match = matches[0];
      expect(match.to - match.from).toBe(query.length);
      const state = EditorState.create({ doc });
      const changed = state.apply(
        state.tr.insertText("NEW", match.from, match.to),
      ).doc;
      expect(changed.firstChild?.childCount).toBe(3);
      expect(changed.firstChild?.child(1).type.name).toBe("md_span");
      expect(changed.textContent).toBe(doc.textContent.replace(query, "NEW"));
    },
  );
  it("rejects invalid regex and terminates on zero-width matches", () => {
    expect(computeMatches(doc, "[", false, true).error).toBe(true);
    const result = computeMatches(doc, "(?=o)", false, true);
    expect(result.matches.length).toBe(2);
    expect(result.matches.every((match) => match.from === match.to)).toBe(true);
  });
});

describe("regex replace", () => {
  it("keeps only where each match is, nothing it captured", () => {
    const text = schema.node("doc", null, [
      schema.node("paragraph", null, schema.text("a1 b2 c3")),
    ]);
    const { matches } = computeMatches(text, "([a-z])(\\d)", false, true);
    expect(matches).toHaveLength(3);
    for (const m of matches)
      expect(Object.keys(m).sort()).toEqual(["from", "to"]);
  });

  it("writes out what each match captured where it was found, lookarounds too", () => {
    const text = schema.node("doc", null, [
      schema.node("paragraph", null, schema.text("price: 10 USD, 20 USD")),
    ]);
    const captured = (query: string) =>
      capturedIn(
        text,
        compileQuery(query, false, true)!,
        computeMatches(text, query, false, true).matches,
      );
    const lookbehind = captured("(?<=: )(\\d+) USD");
    expect(lookbehind).toHaveLength(1);
    expect(expandReplacement("$$$1 ($&)", lookbehind[0])).toBe("$10 (10 USD)");
    const named = captured("(?<n>\\d+) USD");
    expect(named.map((m) => expandReplacement("<$<n>>", m))).toEqual([
      "<10>",
      "<20>",
    ]);
  });

  it("writes \\n, \\t and \\\\ as a newline, a tab and a backslash", () => {
    const [m] = capturedIn(
      doc,
      compileQuery("(b)old", false, true)!,
      computeMatches(doc, "(b)old", false, true).matches,
    );
    expect(expandReplacement("\\n$1\\t\\\\n\\d\\$1", m)).toBe("\nb\t\\n\\d\\b");
  });
});

describe("the search follows edits", () => {
  const nested = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "text*", group: "block" },
      quote: { content: "block+", group: "block" },
      text: {},
    },
  });
  const p = (text: string) =>
    nested.node("paragraph", null, text ? nested.text(text) : []);
  const start = () =>
    EditorState.create({
      doc: nested.node("doc", null, [
        p("a cat sat"),
        nested.node("quote", null, [p("cat cat"), p("no")]),
        p("cats and cat"),
        p("cat"),
      ]),
      plugins: [findReplace()],
    });
  const searched = (state: EditorState, query: string, useRegex = false) =>
    state.apply(
      state.tr.setMeta(findReplaceKey, {
        type: "search",
        query,
        caseSensitive: false,
        useRegex,
      }),
    );
  /** Each highlight drawn: where, and its class. */
  const shown = (state: EditorState) =>
    findReplaceKey
      .getState(state)!
      .decorations.find()
      .map((d) => {
        const { type } = standIn<{ type: { attrs: { class: string } } }>(
          d.drawn,
        );
        return [d.from, d.to, type.attrs.class];
      })
      .sort((x, y) => Number(x[0]) - Number(y[0]));
  /** What a fresh search of the whole document draws now. */
  const fresh = (state: EditorState) => {
    const find = findReplaceKey.getState(state)!;
    const { matches } = computeMatches(
      state.doc,
      find.query,
      find.caseSensitive,
      find.useRegex,
    );
    return {
      matches,
      shown: matches
        .map((m, i) => [
          m.from,
          m.to,
          i === find.activeIndex
            ? "find-match find-match-active"
            : "find-match",
        ])
        // An empty match has nothing to highlight.
        .filter(([from, to]) => to !== from),
    };
  };

  it("matches a fresh search after every kind of edit, highlights too", () => {
    // A seeded walk of edits: typing, deleting across blocks, splitting,
    // whole blocks added, joins, several steps in one transaction.
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 16807) % 2147483647;
      return seed % n;
    };
    const edits = [
      (tr: Transaction, at: number) =>
        tr.insertText(["c", "at", "cat ", " "][random(4)], at),
      (tr: Transaction, at: number) =>
        tr.delete(at, Math.min(at + 1 + random(6), tr.doc.content.size)),
      (tr: Transaction, at: number) => tr.split(at),
      (tr: Transaction, at: number) =>
        tr.insert(at, p(["cat", "", "a cat"][random(3)])),
      (tr: Transaction, at: number) => tr.join(at),
    ];
    for (const [query, regex] of [
      ["cat", false],
      ["c?a", true],
      ["(?=t)", true],
    ] as const) {
      let state = searched(start(), query, regex);
      for (let round = 0; round < 300; round++) {
        const tr = state.tr;
        for (let k = 1 + random(2); k > 0; k--) {
          try {
            edits[random(edits.length)](tr, random(tr.doc.content.size + 1));
          } catch {
            // Not a place that edit can be made.
          }
        }
        if (!tr.docChanged) continue;
        state = state.apply(tr);
        if (random(5) === 0)
          state = state.apply(
            state.tr.setMeta(findReplaceKey, {
              type: "setActive",
              index: random(4),
            }),
          );
        const now = fresh(state);
        expect(findReplaceKey.getState(state)!.matches).toEqual(now.matches);
        expect(shown(state)).toEqual(now.shown);
      }
    }
  });

  it("matches a fresh search after an edit changing hundreds of matches, and its undo", () => {
    let state = searched(
      EditorState.create({
        doc: nested.node(
          "doc",
          null,
          Array.from({ length: 200 }, () => p("cat a cat b cat")),
        ),
        plugins: [findReplace()],
      }),
      "cat",
    );
    const original = state.doc;
    // Every match replaced, last first, in one transaction; then put back.
    const matches = findReplaceKey.getState(state)!.matches;
    const tr = state.tr;
    for (const m of [...matches].reverse()) tr.insertText("dog", m.from, m.to);
    state = state.apply(tr);
    expect(fresh(state).matches).toHaveLength(0);
    expect(findReplaceKey.getState(state)!.matches).toEqual([]);
    expect(shown(state)).toEqual([]);
    state = state.apply(
      state.tr.replaceWith(0, state.doc.content.size, original.content),
    );
    const now = fresh(state);
    expect(now.matches).toHaveLength(600);
    expect(findReplaceKey.getState(state)!.matches).toEqual(now.matches);
    expect(shown(state)).toEqual(now.shown);
  });

  it("keeps the highlights of the blocks an edit didn't touch", () => {
    let state = searched(start(), "cat");
    // The last block's: the current match is the first, drawn anew.
    const end = state.doc.content.size;
    const before = findReplaceKey
      .getState(state)!
      .decorations.find(end - 4, end - 1);
    state = state.apply(state.tr.insertText("cat ", 3));
    const after = findReplaceKey
      .getState(state)!
      .decorations.find(end, end + 3);
    expect(after).toHaveLength(1);
    // find() hands out copies at absolute positions; the drawing inside
    // is the one made before the edit, not made again.
    const drawing = (d: (typeof after)[number]) =>
      standIn<{ type: object }>(d).type;
    expect(drawing(after[0])).toBe(drawing(before[0]));
  });
});
