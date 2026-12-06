import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import {
  AllSelection,
  EditorState,
  TextSelection,
  type Transaction,
} from "@milkdown/kit/prose/state";
import {
  createLazyBlocksPlugin,
  flipOf,
  isBlockDrawn,
  lazyBlocksKey,
  type LazyBlocksMeta,
} from "./lazy-blocks-state";
import { topLevelIndex } from "../top-level-blocks";

const schema = new Schema({
  nodes: {
    doc: { content: "(paragraph | math_block)+" },
    paragraph: { content: "text*" },
    math_block: { content: "text*" },
    text: {},
  },
});

/** `count` paragraphs of 100 characters; past about 1,500 not all are
 *  drawn as it opens (FIRST_DRAW_WEIGHT). */
function start(count: number) {
  const line = (i: number) => `${i}`.padEnd(100, ".");
  return EditorState.create({
    schema,
    doc: schema.node(
      "doc",
      null,
      Array.from({ length: count }, (_, i) =>
        schema.node("paragraph", null, schema.text(line(i))),
      ),
    ),
    plugins: [createLazyBlocksPlugin()],
  });
}

/** Indices of the paragraphs drawn in full. */
function drawn(state: EditorState): number[] {
  const plugin = lazyBlocksKey.getState(state)!;
  const found: number[] = [];
  state.doc.forEach((node, pos, index) => {
    if (isBlockDrawn(plugin, pos, node)) found.push(index);
  });
  return found;
}

/** Indices of the blocks the view is told to draw anew: drawn or not. */
function flips(state: EditorState): Record<number, boolean> {
  const set = lazyBlocksKey.getState(state)!.flips;
  const found: Record<number, boolean> = {};
  state.doc.forEach((node, pos, index) => {
    const flip = flipOf(
      set
        .find(pos, pos + node.nodeSize)
        .filter((d) => d.from === pos && d.to === pos + node.nodeSize),
    );
    if (flip !== undefined) found[index] = flip;
  });
  return found;
}

/** The position of paragraph `index`'s start. */
function blockStart(state: EditorState, index: number): number {
  let at = 0;
  for (let i = 0; i < index; i++) at += state.doc.child(i).nodeSize;
  return at;
}

const withMeta = (tr: Transaction, meta: LazyBlocksMeta) =>
  tr.setMeta(lazyBlocksKey, meta);

describe("drawing a long document's blocks lazily", () => {
  it("keeps the caret's block drawn when the view releases it", () => {
    let state = start(2000);
    state = state.apply(
      withMeta(state.tr, { release: [0, blockStart(state, 5)] }),
    );
    expect(drawn(state)).toContain(0);
    expect(drawn(state)).not.toContain(5);
  });

  it("draws both halves of a paragraph split in two", () => {
    let state = start(2000);
    state = state.apply(state.tr.split(blockStart(state, 10) + 50));
    expect(drawn(state)).toEqual(expect.arrayContaining([10, 11]));
  });

  it("draws what is pasted far from the drawn blocks", () => {
    let state = start(2000);
    const at = blockStart(state, 1800);
    state = state.apply(
      state.tr.insert(at, schema.node("paragraph", null, schema.text("new"))),
    );
    expect(drawn(state)).toContain(1800);
    expect(state.doc.child(1800).textContent).toBe("new");
  });

  it("draws only the ends of a change as large as a reload", () => {
    let state = start(2000);
    const fresh = start(2000).doc;
    state = state.apply(
      state.tr.replaceWith(0, state.doc.content.size, fresh.content),
    );
    expect(drawn(state).length).toBeLessThan(50);
    expect(drawn(state)).toContain(1999);
  });

  it("draws only the ends of many small changes through the document", () => {
    let state = start(4000);
    const before = drawn(state).length;
    // One letter in every paragraph, last first, as Replace All writes.
    const tr = state.tr;
    for (let i = 3999; i >= 0; i--) {
      const at = blockStart(state, i) + 2;
      tr.insertText("x", at, at + 1);
    }
    state = state.apply(tr);
    expect(drawn(state).length).toBeLessThanOrEqual(before + 1);
    expect(drawn(state)).toContain(3999);
    // A few, near or far, are all drawn.
    const few = state.tr;
    for (const i of [3990, 3000, 5])
      few.insertText("y", blockStart(state, i) + 2, blockStart(state, i) + 3);
    state = state.apply(few);
    expect(drawn(state)).toEqual(expect.arrayContaining([3000, 3990]));
  });
});

describe("what is drawn as it opens", () => {
  /** `count` blocks of a short formula's length, each a `type`. */
  const blocks = (count: number, type: string) =>
    EditorState.create({
      schema,
      doc: schema.node(
        "doc",
        null,
        Array.from({ length: count }, (_, i) =>
          schema.node(type, null, schema.text(`x_{${i}}^2`)),
        ),
      ),
      plugins: [createLazyBlocksPlugin()],
    });

  it("is a short document whole, with no size where that turns off", () => {
    const state = blocks(120, "paragraph");
    expect(drawn(state)).toHaveLength(120);
  });

  it("is out from the caret as far as its weight affords, not its length", () => {
    // A few thousand characters either way: as formulas, too much at once.
    const state = blocks(120, "math_block");
    expect(drawn(state).length).toBeGreaterThan(40);
    expect(drawn(state).length).toBeLessThan(120);
    expect(drawn(state)[0]).toBe(0);
  });

  it("is the last blocks with the selection at the document's very end", () => {
    const { doc } = start(10);
    const state = EditorState.create({
      doc,
      selection: new AllSelection(doc),
      plugins: [createLazyBlocksPlugin()],
    });
    expect(drawn(state)).toHaveLength(10);
  });

  it("is the caret's surroundings, either side", () => {
    let state = start(4000);
    const at = blockStart(state, 3000) + 1;
    state = EditorState.create({
      doc: state.doc,
      selection: TextSelection.create(state.doc, at),
      plugins: [createLazyBlocksPlugin()],
    });
    const shown = drawn(state);
    expect(shown).toContain(3000);
    expect(shown[0]).toBeGreaterThan(2000);
    expect(shown.at(-1)).toBeLessThan(4000);
    expect(shown.at(-1)! - 3000).toBeGreaterThan(500);
  });
});

describe("what the view is told", () => {
  it("is nothing while typing in a drawn block", () => {
    let state = start(2000);
    state = state.apply(state.tr.insertText("x", 3));
    expect(flips(state)).toEqual({});
    expect(lazyBlocksKey.getState(state)!.flips.find()).toHaveLength(0);
  });

  it("is the blocks drawn and released, for that transaction only", () => {
    let state = start(2000);
    state = state.apply(
      withMeta(state.tr, {
        draw: [blockStart(state, 1800)],
        release: [blockStart(state, 30)],
      }),
    );
    expect(flips(state)).toEqual({ 30: false, 1800: true });
    state = state.apply(state.tr.insertText("x", 3));
    expect(flips(state)).toEqual({});
  });
});

describe("finding a top-level block by position", () => {
  it("finds the block a position is in, its start and its end included", () => {
    const { doc } = start(10);
    // Each paragraph is 102 positions long.
    expect(topLevelIndex(doc, 0)).toBe(0);
    expect(topLevelIndex(doc, 101)).toBe(0);
    expect(topLevelIndex(doc, 102)).toBe(1);
    expect(topLevelIndex(doc, doc.content.size)).toBe(9);
  });
});
