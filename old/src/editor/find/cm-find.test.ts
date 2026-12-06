// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { cmFind, sourceFind } from "./cm-find";
import { expandReplacement } from "./find-query";
import {
  detectFormat,
  toEditorText,
  toFileText,
} from "../../document/file-format";

function source(doc: string) {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [history(), sourceFind] }),
    parent: document.body,
  });
  return { view, find: cmFind(() => view) };
}

/** Each highlight drawn: where, and whether it is the current one. */
const shown = (view: EditorView) => {
  const out: [number, number, string][] = [];
  for (const set of view.state.facet(EditorView.decorations))
    if (typeof set !== "function")
      set.between(0, view.state.doc.length, (from, to, deco) => {
        out.push([from, to, deco.spec.class]);
      });
  return out;
};

const search = (query: string, useRegex = false) =>
  ({ type: "search", query, caseSensitive: false, useRegex }) as const;

describe("find in the source", () => {
  it("finds from the caret on, highlights, and follows edits", () => {
    const { view, find } = source("cat dog cat\n# Cat");
    view.dispatch({ selection: { anchor: 5 } });
    const found = find.apply(search("cat"));
    expect(found.matches.map((m) => m.from)).toEqual([0, 8, 14]);
    expect(found.activeIndex).toBe(1);
    expect(view.dom.querySelectorAll(".find-match").length).toBe(3);
    view.dispatch({ changes: { from: 0, to: 3, insert: "" } });
    expect(find.state().matches.length).toBe(2);
    view.destroy();
  });

  it("replaces all as one undo step, regex captures written out", () => {
    const { view, find } = source("a1 b2 c3");
    const found = find.apply(search("([a-z])(\\d)", true));
    const captured = find.captured(found.matches);
    find.replace(
      found.matches.map((m, i) => ({
        ...m,
        text: `${captured[i]![2]}${captured[i]![1]}`,
      })),
    );
    expect(view.state.doc.toString()).toBe("1a 2b 3c");
    undo(view);
    expect(view.state.doc.toString()).toBe("a1 b2 c3");
    view.destroy();
  });

  it.each([
    ["\\n\\n", "a\r\n\r\nb\r\n\r\nc\r\n", "a\r\nb\r\nc\r\n"],
    ["\\r?\\n\\r?\\n", "a\n\nb\n\nc\n", "a\nb\nc\n"],
  ])(
    "a regex Replace All of %s with \\n joins the lines",
    (query, raw, want) => {
      // As the file is opened and saved: CRLF read as "\n", written back.
      const { view, find } = source(toEditorText(raw));
      const found = find.apply(search(query, true));
      const captured = find.captured(found.matches);
      find.replace(
        found.matches.map((m, i) => ({
          ...m,
          text: expandReplacement("\\n", captured[i]),
        })),
      );
      expect(toFileText(view.state.doc.toString(), detectFormat(raw))).toBe(
        want,
      );
      view.destroy();
    },
  );

  it("closing clears the highlights and selects the match", () => {
    const { view, find } = source("one two");
    const found = find.apply(search("two"));
    find.clear(found.matches[0]!, false);
    expect(find.state().matches).toEqual([]);
    expect(view.dom.querySelectorAll(".find-match").length).toBe(0);
    expect(view.state.selection.main).toMatchObject({ from: 4, to: 7 });
    view.destroy();
  });

  it("matches a fresh search after every kind of edit, highlights too", () => {
    let seed = 3;
    const random = (n: number) => {
      seed = (seed * 16807) % 2147483647;
      return seed % n;
    };
    const pieces = ["cat", "c", "at", "\n", " ", "Cat\ncat", "", "ca"];
    for (const [query, regex] of [
      ["cat", false],
      ["c\\s*a", true],
      ["(?=t)", true],
    ] as const) {
      const { view, find } = source("a cat sat\ncat cat\n\nno cats\ncat");
      find.apply(search(query, regex));
      for (let round = 0; round < 300; round++) {
        const size = view.state.doc.length;
        // One to three changes at once, inserting, deleting or both.
        const changes = [0, 1, 2].slice(0, 1 + random(3)).map(() => {
          const from = random(size + 1);
          return {
            from,
            to: Math.min(size, from + random(5)),
            insert: pieces[random(pieces.length)],
          };
        });
        try {
          view.dispatch({ changes: view.state.changes(changes) });
        } catch {
          continue;
        }
        if (random(5) === 0)
          find.apply({ type: "setActive", index: random(4) });
        const state = find.state();
        const fresh = source(view.state.doc.toString());
        const matches = fresh.find.apply(search(query, regex)).matches;
        expect(state.matches).toEqual(matches);
        expect(shown(view)).toEqual(
          matches
            .map((m, i) => [
              m.from,
              m.to,
              i === state.activeIndex
                ? "find-match find-match-active"
                : "find-match",
            ])
            .filter(([from, to]) => from !== to),
        );
        fresh.view.destroy();
      }
      view.destroy();
    }
  });

  it("follows a replacement of hundreds of matches, and its undo", () => {
    const { view, find } = source("cat a cat\n".repeat(100));
    const found = find.apply(search("cat"));
    find.replace(found.matches.map((m) => ({ ...m, text: "dog cat" })));
    const highlights = () => shown(view).length;
    const fresh = (doc: string) => {
      const other = source(doc);
      const matches = other.find.apply(search("cat")).matches;
      other.view.destroy();
      return matches;
    };
    expect(find.state().matches).toEqual(fresh(view.state.doc.toString()));
    expect(highlights()).toBe(200);
    undo(view);
    expect(find.state().matches).toEqual(fresh(view.state.doc.toString()));
    expect(highlights()).toBe(200);
    view.destroy();
  });

  it("says when a regex doesn't compile", () => {
    const { view, find } = source("x");
    expect(find.apply(search("(", true)).error).toBe(true);
    view.destroy();
  });
});
