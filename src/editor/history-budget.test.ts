// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { editorViewCtx } from "@milkdown/kit/core";
import { createTestEditor } from "./editor-test-kit";
import { Schema } from "@milkdown/kit/prose/model";
import {
  closeHistory,
  history,
  undo,
  undoDepth,
} from "@milkdown/kit/prose/history";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { branchWeight, budgeted, withinBudget } from "./history-budget";
import { historyOf } from "./left-history";
import { replaceEachTr } from "./find/replace-each";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "text*" },
    text: {},
  },
});

/** A state of `n` paragraphs "cat i", with the budgeted history. */
function start(n: number) {
  const doc = schema.node(
    "doc",
    null,
    Array.from({ length: n }, (_, i) =>
      schema.node("paragraph", null, schema.text(`cat ${i}`)),
    ),
  );
  let state = EditorState.create({
    doc,
    plugins: [budgeted(history({ depth: Infinity }))],
  });
  const apply = (tr: Transaction) => (state = state.apply(closeHistory(tr)));
  return { get: () => state, apply };
}

/** Every "cat"/"dog" swapped for the other, as Replace All does. */
function replaceAll(state: EditorState) {
  const edits: { from: number; to: number; text: string }[] = [];
  state.doc.descendants((node, pos) => {
    if (node.isText)
      edits.push({
        from: pos,
        to: pos + 3,
        text: node.text!.startsWith("cat") ? "dog" : "cat",
      });
  });
  return replaceEachTr(state, edits)!;
}

const historyState = (state: EditorState) => historyOf(state)!.at;

describe("undo history held to a size", () => {
  it("keeps every small event in the editor, not the last hundred", async () => {
    const editor = await createTestEditor("Text");
    const view = editor.ctx.get(editorViewCtx);
    for (let i = 0; i < 300; i++)
      view.dispatch(closeHistory(view.state.tr.insertText("x", 2)));
    expect(undoDepth(view.state)).toBe(300);
    await editor.destroy();
  });

  it("lets the oldest events go past its bytes, keeping the newest", () => {
    const s = start(2000);
    for (let i = 0; i < 6; i++) s.apply(replaceAll(s.get()));
    const at = historyState(s.get());
    const one = branchWeight(at.done) / 6;
    const trimmed = withinBudget(at, one * 2.5);
    expect(trimmed.done.eventCount).toBe(2);
    expect(branchWeight(trimmed.done)).toBeLessThanOrEqual(one * 2.5);
    // Even over its bytes, what was just done can be undone.
    expect(withinBudget(at, 1).done.eventCount).toBe(1);
  });

  it("weighs a Replace All by its matches, packed: a few dozen bytes each", () => {
    const s = start(2000);
    s.apply(replaceAll(s.get()));
    const weight = branchWeight(historyState(s.get()).done);
    expect(weight / 2000).toBeLessThan(48);
  });

  it("still undoes after trimming", () => {
    const s = start(50);
    for (let i = 0; i < 4; i++) s.apply(replaceAll(s.get()));
    const at = historyState(s.get());
    const key = s.get().plugins[0].spec.key!;
    s.apply(
      s
        .get()
        .tr.setMeta(key, {
          historyState: withinBudget(at, branchWeight(at.done) / 2),
        })
        .setMeta("addToHistory", false),
    );
    const before = s.get().doc.textContent;
    expect(undo(s.get(), s.apply)).toBe(true);
    expect(s.get().doc.textContent).not.toBe(before);
    expect(undoDepth(s.get())).toBeGreaterThanOrEqual(0);
  });
});
