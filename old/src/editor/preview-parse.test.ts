// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import { closeViews, openView } from "./editor-view-kit";
import { parseChange, parseWhole, type PreviewParse } from "./preview-parse";
import { parseMarkdownSource } from "./markdown/parse-markdown-source";

let editor: Editor;
beforeAll(async () => {
  editor = (await openView("")).editor;
});
afterAll(closeViews);

const whole = (text: string) => editor.action((ctx) => parseWhole(ctx, text))!;
const change = (was: PreviewParse, text: string) =>
  editor.action((ctx) => parseChange(ctx, was, text));

const BLOCKS = [
  "# Title",
  "A paragraph with **bold** and $x^2$.",
  "- one\n- two\n- three",
  "| a | b |\n|---|---|\n| 1 | 2 |",
  "```js\nconst a = 1;\n\nconst b = 2;\n```",
  "$$\n\\int x\\,dx\n$$",
  "> a quote",
  "Second paragraph.",
  "<div>html</div>",
  "Last paragraph.",
];
const DOC = BLOCKS.join("\n\n") + "\n\n## Title\n";

/** `text` with `cut` replaced by `put` at its first `at`. */
const edit = (text: string, at: string, cut: number, put: string) => {
  const i = text.indexOf(at);
  return text.slice(0, i) + put + text.slice(i + cut);
};

describe("the preview's parse by pieces", () => {
  it("reads a whole text as the editor's own parser does", () => {
    const own = editor.action((ctx) => parseMarkdownSource(ctx, DOC))!;
    expect(whole(DOC).doc.eq(own)).toBe(true);
  });

  it("reads only the changed block and its neighbours again, the rest kept as they were", () => {
    const was = whole(DOC);
    const next = edit(DOC, "Second paragraph.", 0, "The ");
    const got = change(was, next)!;
    expect(got).not.toBeNull();
    expect(got.doc.eq(whole(next).doc)).toBe(true);
    let read = 0;
    got.doc.forEach((node, _, i) => {
      if (node !== was.doc.child(i)) read++;
    });
    // The paragraph typed in; the quote and the HTML around it, read
    // again, keep their nodes.
    expect(read).toBe(1);
  });

  // Each edit, then each next edit on the result, read by pieces wherever
  // that is allowed, must give exactly what reading the whole text gives.
  const EDITS: [string, string, number, string, boolean?][] = [
    ["typing in a paragraph", "A paragraph", 0, "Now ", true],
    ["typing at the very start", "# Title", 0, "x", true],
    [
      "a heading renamed, its repeat's id following",
      "Title\n\nA",
      0,
      "New ",
      true,
    ],
    ["typing at the very end", "Last paragraph.", 15, " More.", true],
    ["a fence opened that swallows what follows", "Second", 0, "```\n"],
    ["a maths block left open", "> a quote", 0, "$$\n"],
    ["an HTML comment left open", "Second", 0, "<!--\n"],
    ["a setext underline under a paragraph", "\n\nSecond", 0, "\n==="],
    ["two paragraphs joined", "\n\nLast", 2, "\n"],
    ["a list item added after the list", "- three", 7, "\n\n- four", true],
    ["a list item made of a paragraph", "Second", 0, "- "],
    ["a blank line inside a fence", "const b", 0, "\n\n"],
    ["front matter added at the top", "# Title", 0, "---\ntitle: x\n---\n"],
    ["a block deleted", "> a quote\n\n", 11, "", true],
    ["everything after the title deleted", "\n\nA paragraph", DOC.length, ""],
  ];
  for (const [what, at, cut, put, byPieces] of EDITS)
    it(`gives what a whole read gives: ${what}`, () => {
      const was = whole(DOC);
      const next = edit(DOC, at, cut, put);
      const got = change(was, next);
      // Writing as most writing goes is read by pieces.
      if (byPieces) expect(got).not.toBeNull();
      const full = whole(next);
      if (got) {
        expect(got.doc.eq(full.doc)).toBe(true);
        expect(got.units).toEqual(full.units);
      }
      // And back again.
      const back = got ? change(got, DOC) : null;
      if (back) expect(back.doc.eq(whole(DOC).doc)).toBe(true);
    });

  it("gives what a whole read gives through a run of random edits", () => {
    // Seeded: the same run everywhere.
    let seed = 7;
    const random = () =>
      ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const KEYS = [
      "#",
      "-",
      "*",
      "`",
      "$",
      ">",
      "|",
      "\n",
      "\n\n",
      " ",
      "a",
      "<",
    ];
    let text = DOC;
    let was = whole(text);
    for (let i = 0; i < 150; i++) {
      const at = Math.floor(random() * text.length);
      const next =
        random() < 0.3
          ? text.slice(0, at) + text.slice(at + 1)
          : text.slice(0, at) +
            KEYS[Math.floor(random() * KEYS.length)] +
            text.slice(at);
      // A text the parser's own development checks trip on (the app reads
      // those as source): not this test's to judge.
      let full: PreviewParse;
      try {
        full = whole(next);
      } catch {
        continue;
      }
      text = next;
      const got = change(was, text);
      if (got) expect(got.doc.eq(full.doc)).toBe(true);
      was = got ?? full;
    }
  });

  it("reads the whole text where a definition is added, changed or hidden in a block", () => {
    const was = whole(DOC);
    expect(
      change(was, edit(DOC, "Second", 0, "[ref]: https://example.com\n\n")),
    ).toBeNull();
    const defined = whole(`${DOC}\n[ref]: https://example.com\n`);
    expect(
      change(defined, edit(defined.text, "example.com", 0, "x.")),
    ).toBeNull();
    // Typed onto the blank line before it, the definition joins the
    // paragraph: links anywhere stop being links.
    const last = whole(`${DOC}\nLast\n\n[ref]: https://example.com\n`);
    const joined = change(last, edit(last.text, "\n\n[ref]", 1, "\nmore\n"));
    if (joined) expect(joined.doc.eq(whole(joined.text).doc)).toBe(true);
    // A definition-like line inside a paragraph: never by pieces.
    const inside = whole(`${DOC}\nText\n[ref]: https://example.com\n`);
    expect(inside.definitions).toBeNull();
  });

  it("reads a long document's footnotes and links by pieces, as a whole read would", () => {
    const notes = Array.from(
      { length: 200 },
      (_, i) => `[^n${i}]: Note ${i}.\n\n[r${i}]: https://x.org/${i} "T${i}"`,
    );
    const text = `${DOC}\nSee [it][r150] and[^n7], *here*.\n\n${notes.join("\n\n")}\n`;
    let was = whole(text);
    expect(was.definitions?.parts.length).toBe(400);
    let next = text;
    for (const put of [" [more][r3]", "[^n199]", " x", "\n\nNew [r9] para."]) {
      next = edit(next, "*here*", 6, `*here*${put}`);
      const got = change(was, next);
      expect(got).not.toBeNull();
      expect(got!.doc.eq(whole(next).doc)).toBe(true);
      expect(got!.units).toEqual(whole(next).units);
      was = got!;
    }
  });

  it("gives what a whole read gives through random edits beside definitions", () => {
    let seed = 11;
    const random = () =>
      ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const KEYS = ["[", "]", ":", "^", "\n", "\n\n", " ", "a", "-", "`"];
    let text = `${DOC}\nA [x][r1] and [y][] and [^1].\n\n[r1]: /one\n\n[y]: /two\n\n[^1]: Note.\n`;
    let was = whole(text);
    for (let i = 0; i < 150; i++) {
      const at = Math.floor(random() * text.length);
      const next =
        random() < 0.3
          ? text.slice(0, at) + text.slice(at + 1)
          : text.slice(0, at) +
            KEYS[Math.floor(random() * KEYS.length)] +
            text.slice(at);
      let full: PreviewParse;
      try {
        full = whole(next);
      } catch {
        continue;
      }
      text = next;
      const got = change(was, text);
      if (got) expect(got.doc.eq(full.doc)).toBe(true);
      was = got ?? full;
    }
  });
});
