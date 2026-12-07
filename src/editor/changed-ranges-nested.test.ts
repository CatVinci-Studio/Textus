import { describe, expect, it } from "vitest";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, type DecorationSet } from "@milkdown/kit/prose/view";
import { decorateAll, redecorateChanged } from "./changed-ranges";

// Edits inside lists, quotes and long blocks: what is drawn again is the
// textblock (or the matched node) typed in, not the top-level block around it.

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    code_block: { content: "text*", group: "block", code: true },
    list: { content: "item+", group: "block" },
    item: { content: "block+" },
    quote: { content: "block+", group: "block" },
    text: {},
  },
});
const { paragraph, list, item, quote, code_block } = schema.nodes;
const p = (text: string) => paragraph.create(null, schema.text(text));

const ranges = (set: DecorationSet) =>
  set.find().map((d) => [d.from, d.to, (d.spec as { n?: string }).n]);

/** Marks each word of what `match` accepts, counting the nodes drawn. */
function drawer(match: (node: ProseNode) => boolean) {
  const drawn: string[] = [];
  const decorate = (node: ProseNode, pos: number) => {
    drawn.push(node.type.name);
    const found: Decoration[] = [];
    node.descendants((child, at) => {
      if (!child.isText) return true;
      for (const word of child.text!.matchAll(/\w+/g)) {
        const from = pos + 1 + at + word.index;
        found.push(
          Decoration.inline(from, from + word[0].length, {}, { n: word[0] }),
        );
      }
      return false;
    });
    return found;
  };
  return { drawn, decorate, match };
}

function check(
  doc: ProseNode,
  match: (node: ProseNode) => boolean,
  edit: (state: EditorState) => Transaction,
) {
  const { drawn, decorate } = drawer(match);
  let state = EditorState.create({ doc });
  const set = decorateAll(doc, match, decorate);
  drawn.length = 0;
  const tr = edit(state);
  const next = redecorateChanged(set, tr, match, decorate);
  const redrawn = [...drawn];
  state = state.apply(tr);
  expect(ranges(next)).toEqual(ranges(decorateAll(state.doc, match, decorate)));
  return redrawn;
}

const isTextblock = (node: ProseNode) => node.isTextblock;
const longList = () =>
  schema.node("doc", null, [
    p("before"),
    list.create(
      null,
      Array.from({ length: 50 }, (_, i) => item.create(null, p(`item ${i}`))),
    ),
    p("after"),
  ]);
/** The position inside item `i`'s paragraph, after its first letter. */
const inItem = (doc: ProseNode, i: number) => {
  let at = -1;
  doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === `item ${i}`) at = pos + 2;
    return at < 0;
  });
  return at;
};

describe("redecorateChanged in nested blocks", () => {
  it("draws only the item's paragraph again for a key typed in a long list", () => {
    const doc = longList();
    const drawn = check(doc, isTextblock, (s) =>
      s.tr.insertText("z", inItem(doc, 25)),
    );
    expect(drawn).toEqual(["paragraph"]);
  });

  it("draws the same as drawing everything after items are split, joined and removed", () => {
    const doc = longList();
    check(doc, isTextblock, (s) => s.tr.split(inItem(doc, 10), 2));
    check(doc, isTextblock, (s) => s.tr.join(inItem(doc, 11) - 3));
    check(doc, isTextblock, (s) =>
      s.tr.delete(inItem(doc, 5) - 3, inItem(doc, 7) - 3),
    );
    check(doc, isTextblock, (s) =>
      s.tr.replaceWith(
        inItem(doc, 3) - 1,
        inItem(doc, 3) + 5,
        schema.text("x"),
      ),
    );
  });

  it("drops a word's mark that a split stretched over two paragraphs", () => {
    const doc = schema.node("doc", null, [p("one"), p("split here"), p("two")]);
    // "spl|it": the mark on "split" maps over the new paragraph boundary.
    check(doc, isTextblock, (s) => s.tr.split(9));
  });

  it("draws a matched container whole, never a part of it", () => {
    const isQuote = (node: ProseNode) => node.type === quote;
    const doc = schema.node("doc", null, [
      list.create(null, [
        item.create(null, p("one")),
        item.create(null, quote.create(null, [p("quoted"), p("more")])),
      ]),
    ]);
    let at = -1;
    doc.descendants((node, pos) => {
      if (node.textContent === "more") at = pos + 2;
      return at < 0;
    });
    const drawn = check(doc, isQuote, (s) => s.tr.insertText("z", at));
    expect(drawn).toEqual(["quote"]);
  });
});

describe("redecorateChanged in a long code block", () => {
  it("draws a 20,000-token block again in linear time", () => {
    const text = Array.from({ length: 4000 }, (_, i) => `a${i} b c d e`).join(
      "\n",
    );
    const doc = schema.node("doc", null, [
      code_block.create(null, schema.text(text)),
    ]);
    const isCode = (node: ProseNode) => node.type === code_block;
    const { decorate } = drawer(isCode);
    const set = decorateAll(doc, isCode, decorate);
    const state = EditorState.create({ doc });
    const tr = state.tr.insertText("z", 3);
    const started = performance.now();
    const next = redecorateChanged(set, tr, isCode, decorate);
    // Removing the old tokens one by one took 3.7 s here.
    expect(performance.now() - started).toBeLessThan(1000);
    expect(next.find().length).toBe(20_000);
  });
});
