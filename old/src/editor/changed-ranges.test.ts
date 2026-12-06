import { writtenBy } from "./doc-index";
import { describe, expect, it } from "vitest";
import {
  Fragment,
  Schema,
  Slice,
  type Node as ProseNode,
} from "@milkdown/kit/prose/model";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { AttrStep } from "@milkdown/kit/prose/transform";
import { Decoration, type DecorationSet } from "@milkdown/kit/prose/view";
import {
  changedRanges,
  changedRangesOf,
  decorateAll,
  touchedBlocks,
  redecorateChanged,
  redrawBlocks,
  replaceDrawn,
  touchesNode,
} from "./changed-ranges";
import { ReplaceEachStep } from "./find/replace-each";
import type { Replacement } from "./find/packed-replacements";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    code_block: {
      content: "text*",
      group: "block",
      code: true,
      attrs: { language: { default: "" } },
    },
    text: {},
  },
});

const isCode = (node: ProseNode) => node.type.name === "code_block";
const mark = (node: ProseNode, pos: number) => [
  Decoration.node(pos, pos + node.nodeSize, { class: "x" }),
];

const ranges = (set: DecorationSet) => set.find().map((d) => [d.from, d.to]);

function start() {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("one")]),
    schema.node("code_block", null, [schema.text("a\nb")]),
    schema.node("paragraph", null, [schema.text("two")]),
  ]);
  const state = EditorState.create({ doc });
  return { state, set: decorateAll(doc, isCode, mark) };
}

describe("redecorateChanged", () => {
  it("draws the same as drawing everything, after each kind of edit", () => {
    let { state, set } = start();
    const step = (tr: ReturnType<typeof state.tr.insertText>) => {
      set = redecorateChanged(set, tr, isCode, mark);
      state = state.apply(tr);
      expect(ranges(set)).toEqual(ranges(decorateAll(state.doc, isCode, mark)));
    };
    // Typing above a block moves it; typing inside it keeps it.
    step(state.tr.insertText("zz", 1));
    step(state.tr.insertText("\nc", 10));
    // A new block, and a block replaced by a paragraph.
    step(
      state.tr.insert(
        state.doc.content.size,
        schema.node("code_block", null, [schema.text("new")]),
      ),
    );
    const firstBlock = state.doc.child(0).nodeSize;
    step(
      state.tr.setBlockType(
        firstBlock + 1,
        firstBlock + 1,
        schema.nodes.paragraph,
      ),
    );
    expect(ranges(set)).toHaveLength(1);
  });

  it("draws a block again when only an attribute of it changes", () => {
    const { state, set } = start();
    const at = state.doc.child(0).nodeSize;
    let drawn = 0;
    redecorateChanged(
      set,
      state.tr.setNodeAttribute(at, "language", "json"),
      isCode,
      (node, pos) => {
        drawn++;
        return mark(node, pos);
      },
    );
    expect(drawn).toBe(1);
  });

  it("draws nothing again for an edit away from every block", () => {
    const { state, set } = start();
    let drawn = 0;
    const next = redecorateChanged(
      set,
      state.tr.insertText("!", state.doc.content.size - 1),
      isCode,
      (node, pos) => {
        drawn++;
        return mark(node, pos);
      },
    );
    expect(drawn).toBe(0);
    expect(ranges(next)).toEqual(ranges(set));
  });
});

describe("replaceDrawn", () => {
  it("keeps the mapped set when a block draws what it drew", () => {
    const { state, set } = start();
    const at = state.doc.child(0).nodeSize;
    const tr = state.tr.insertText("c", at + 2);
    const mapped = set.map(tr.mapping, tr.doc);
    const block: [number, number] = [at, at + tr.doc.child(1).nodeSize];
    const same = replaceDrawn(
      mapped,
      tr.doc,
      [block],
      mark(tr.doc.child(1), at),
    );
    expect(same).toBe(mapped);
    const other = [Decoration.node(at, block[1], { class: "y" })];
    const changed = replaceDrawn(mapped, tr.doc, [block], other);
    expect(changed).not.toBe(mapped);
    expect(changed.find()).toHaveLength(1);
  });
});

describe("redecorateChanged, blocks side by side", () => {
  const two = () => {
    const doc = schema.node("doc", null, [
      schema.node("code_block", null, [schema.text("a")]),
      schema.node("code_block", null, [schema.text("b")]),
    ]);
    return {
      state: EditorState.create({ doc }),
      set: decorateAll(doc, isCode, mark),
    };
  };

  it("keeps the next block's decoration when one block is edited", () => {
    const { state, set } = two();
    const tr = state.tr.insertText("!", 2);
    expect(ranges(redecorateChanged(set, tr, isCode, mark))).toEqual([
      [0, 4],
      [4, 7],
    ]);
  });

  it("drops what a block drew inside it once it no longer matches", () => {
    const { state } = two();
    const tokens = (node: ProseNode, pos: number) => [
      Decoration.inline(pos + 1, pos + node.nodeSize - 1, { class: "t" }),
    ];
    const set = decorateAll(state.doc, isCode, tokens);
    const tr = state.tr.setBlockType(1, 1, schema.nodes.paragraph);
    expect(ranges(redecorateChanged(set, tr, isCode, tokens))).toEqual([
      [4, 5],
    ]);
  });
});

describe("touchesNode", () => {
  it("tells an edit in or beside a code block, or one that removes it, from one elsewhere", () => {
    const { state } = start();
    const doc = state.doc;
    const codeAt = doc.child(0).nodeSize;
    const lastAt = codeAt + doc.child(1).nodeSize;
    const far = schema.node("doc", null, [
      ...[0, 1, 2].map((i) => doc.child(i)),
      schema.node("paragraph", null, [schema.text("three")]),
      schema.node("paragraph", null, [schema.text("four")]),
    ]);
    const farState = EditorState.create({ doc: far });
    const typeIn = (s: EditorState, pos: number) => s.tr.insertText("z", pos);
    // Typing in the last paragraph, two blocks after the code.
    const farAt = far.content.size - 2;
    expect(touchesNode(typeIn(farState, farAt), isCode)).toBe(false);
    expect(touchesNode(typeIn(state, codeAt + 2), isCode)).toBe(true);
    expect(touchesNode(state.tr.delete(codeAt, lastAt), isCode)).toBe(true);
    expect(
      touchesNode(state.tr.setNodeAttribute(codeAt, "language", "x"), isCode),
    ).toBe(true);
  });
});

describe("touchesNode, a change of many steps", () => {
  // A code block, then paragraphs; each replacement one letter, last first.
  const doc = schema.node("doc", null, [
    schema.node("code_block", null, [schema.text("a\nb")]),
    ...Array.from({ length: 30 }, () =>
      schema.node("paragraph", null, [schema.text("abcdefgh")]),
    ),
  ]);
  const replaceAll = (stop: number) => {
    const tr = EditorState.create({ doc }).tr;
    for (let at = doc.content.size - 2; at > stop; at -= 3)
      tr.insertText("xy", at, at + 1);
    return tr;
  };

  it("tells replacements away from a code block from ones reaching it", () => {
    const far = replaceAll(40);
    expect(far.steps.length).toBeGreaterThan(64);
    expect(touchesNode(far, isCode)).toBe(false);
    const reaching = replaceAll(0);
    reaching.delete(1, 2);
    expect(touchesNode(reaching, isCode)).toBe(true);
  });
});

describe("a change of many places in one step", () => {
  const doc = schema.node("doc", null, [
    schema.node("code_block", null, [schema.text("a\nb")]),
    ...Array.from({ length: 300 }, () =>
      schema.node("code_block", null, [schema.text("abcdefgh")]),
    ),
    schema.node("paragraph", null, [schema.text("abcdefgh")]),
  ]);
  /** One letter in each block from the `first`th on, as one step. */
  const replaceEach = (first: number) => {
    const replacements: Replacement[] = [];
    doc.forEach((_node, pos, i) => {
      if (i >= first)
        replacements.push({
          from: pos + 2,
          to: pos + 3,
          slice: new Slice(Fragment.from(schema.text("x")), 0, 0),
        });
    });
    return EditorState.create({ doc }).tr.step(
      new ReplaceEachStep(replacements),
    );
  };

  it("is looked at as one span, not mapped back range by range", () => {
    const far = replaceEach(301);
    expect(touchesNode(far, isCode)).toBe(false);
    const many = replaceEach(1);
    many.mapping.invert = () => {
      throw new Error("mapped back range by range");
    };
    expect(touchesNode(many, isCode)).toBe(true);
  });

  it("redraws its blocks looking each decoration up once, not in every block", () => {
    const tr = replaceEach(1);
    const set = decorateAll(tr.before, isCode, mark).map(tr.mapping, tr.doc);
    const blocks = touchedBlocks(tr.doc, changedRanges(tr), isCode);
    let read = 0;
    const counted = new Proxy(blocks, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) read++;
        return Reflect.get(target, key, receiver);
      },
    });
    const redrawn = redrawBlocks(set, tr.doc, counted, isCode, mark);
    expect(ranges(redrawn)).toEqual(ranges(decorateAll(tr.doc, isCode, mark)));
    // 300 blocks, 301 decorations: a few reads each, not 300.
    expect(read).toBeLessThan(20 * blocks.length);
  });
});

describe("changedRangesOf", () => {
  it("maps each transaction's writes into the last document, only those asked", () => {
    const { state } = start();
    const first = state.tr.insertText("AB", 1);
    const second = EditorState.create({ doc: first.doc }).tr.insertText("Z", 1);
    // "AB" at 1, then "Z" before it: the first range grows over both.
    expect(changedRangesOf([first, second])).toEqual([
      [1, 4],
      [1, 2],
    ]);
    expect(changedRangesOf([first, second], [first])).toEqual([[1, 4]]);
  });
});

describe("changedRanges", () => {
  // Each step's ranges mapped through every step after it, one by one,
  // then sorted and merged where they meet: what the one walk per step
  // (doc-index.ts) has to give.
  const merged = (ranges: [number, number][]) =>
    [...ranges]
      .sort((a, b) => a[0] - b[0])
      .reduce<[number, number][]>((out, [from, to]) => {
        const last = out[out.length - 1];
        if (last && from <= last[1]) last[1] = Math.max(last[1], to);
        else out.push([from, to]);
        return out;
      }, []);
  // The same in the document the transaction started from.
  const referenceBefore = (tr: Transaction) => {
    const ranges: [number, number][] = [];
    // Through each earlier step's map inverted, last first.
    const back = (i: number, pos: number, assoc: number) => {
      for (let k = i - 1; k >= 0; k--)
        pos = tr.mapping.maps[k].invert().map(pos, assoc);
      return pos;
    };
    tr.mapping.maps.forEach((map, i) => {
      map.forEach((oldStart, oldEnd) =>
        ranges.push([back(i, oldStart, -1), back(i, oldEnd, 1)]),
      );
      const step = tr.steps[i];
      if (step instanceof AttrStep)
        ranges.push([back(i, step.pos, 1), back(i, step.pos + 1, -1)]);
    });
    return merged(ranges);
  };
  const reference = (tr: Transaction) => {
    const ranges: [number, number][] = [];
    tr.mapping.maps.forEach((map, i) => {
      const after = tr.mapping.slice(i + 1);
      map.forEach((_a, _b, newStart, newEnd) =>
        ranges.push([after.map(newStart, -1), after.map(newEnd, 1)]),
      );
      const step = tr.steps[i];
      if (step instanceof AttrStep)
        ranges.push([after.map(step.pos, 1), after.map(step.pos + 1, -1)]);
    });
    return ranges;
  };
  const line = "abcdefghijklmnopqrstuvwxyz";

  it("gives what mapping step by step gives, in any order of edits", () => {
    let seed = 11;
    const random = (n: number) => {
      seed = (seed * 16807) % 2147483647;
      return seed % n;
    };
    const doc = schema.node(
      "doc",
      null,
      [0, 1, 2, 3].map(() => schema.node("paragraph", null, schema.text(line))),
    );
    const state = EditorState.create({ doc });
    // Replacements, deletions and insertions (the side matters there),
    // written forward, last first, side by side, or anywhere.
    const orders = ["forward", "backward", "anywhere"] as const;
    for (let round = 0; round < 300; round++) {
      const order = orders[round % 3];
      const tr = state.tr;
      let at = order === "backward" ? tr.doc.content.size - 1 : 1;
      for (let k = 2 + random(30); k > 0; k--) {
        const size = tr.doc.content.size;
        const pos =
          order === "anywhere" ? 1 + random(size - 1) : Math.max(1, at);
        if (pos >= size) break;
        const $pos = tr.doc.resolve(pos);
        const end = Math.min($pos.end(), pos + random(3));
        const text = ["", "x", "yz"][random(3)];
        if (text) tr.insertText(text, pos, end);
        else if (end > pos) tr.delete(pos, end);
        else continue;
        const gap = random(3);
        at =
          order === "backward"
            ? pos - 1 - gap
            : pos + text.length + gap + (random(2) ? 0 : 1);
      }
      expect(changedRanges(tr)).toEqual(merged(reference(tr)));
      expect(writtenBy(tr).before).toEqual(referenceBefore(tr));
    }
  });

  it("maps an attribute step's node, and steps around it", () => {
    const { state } = start();
    const codeAt = state.doc.child(0).nodeSize;
    const tr = state.tr
      .insertText("zz", codeAt + 2)
      .setNodeAttribute(codeAt, "language", "x")
      .insertText("q", 1);
    expect(changedRanges(tr)).toEqual(merged(reference(tr)));
  });

  it("maps a step per block, written in any order, in n log n", () => {
    const blocks = 4000;
    const doc = schema.node(
      "doc",
      null,
      Array.from({ length: blocks }, () =>
        schema.node("code_block", null, schema.text("a")),
      ),
    );
    const tr = EditorState.create({ doc }).tr;
    // Last block first, as a heading-id sync or a column's cells do.
    for (let i = blocks - 1; i >= 0; i--)
      tr.setNodeAttribute(i * 3, "language", "x");
    const started = performance.now();
    const { after, before } = writtenBy(tr);
    // Mapping every range so far through each step took 480 ms here, 3 ms now.
    expect(performance.now() - started).toBeLessThan(200);
    expect(after).toEqual(
      Array.from({ length: blocks }, (_, i) => [i * 3, i * 3 + 1]),
    );
    expect(before).toEqual(after);
  });

  it("counts a mark step's text, which maps nothing", () => {
    const { state } = start();
    const strong = new Schema({
      nodes: schema.spec.nodes,
      marks: { strong: {} },
    });
    const doc = strong.nodeFromJSON(state.doc.toJSON());
    const tr = EditorState.create({ doc })
      .tr.addMark(2, 4, strong.marks.strong.create())
      .insertText("zz", 1);
    expect(writtenBy(tr).after).toEqual([
      [1, 3],
      [4, 6],
    ]);
    expect(writtenBy(tr).before).toEqual([
      [1, 1],
      [2, 4],
    ]);
  });
});

describe("touchedBlocks", () => {
  it("gives the blocks a walk over each range meets, edges and all", () => {
    const { state } = start();
    const doc = state.doc;
    const size = doc.content.size;
    const walked = (ranges: [number, number][]) => {
      const blocks = new Map<number, number>();
      for (const [from, to] of ranges)
        doc.nodesBetween(
          Math.max(0, Math.min(from, to) - 1),
          Math.min(size, Math.max(from, to) + 1),
          (node, pos) => {
            blocks.set(pos, pos + node.nodeSize);
            return false;
          },
        );
      return [...blocks].sort((a, b) => a[0] - b[0]);
    };
    for (let from = 0; from <= size; from++)
      for (let to = 0; to <= size; to++)
        expect(touchedBlocks(doc, [[from, to]])).toEqual(walked([[from, to]]));
    expect(touchedBlocks(doc, [])).toEqual([]);
    expect(
      touchedBlocks(doc, [
        [size, size],
        [0, 1],
        [6, 6],
      ]),
    ).toEqual(
      walked([
        [size, size],
        [0, 1],
        [6, 6],
      ]),
    );
  });
});
