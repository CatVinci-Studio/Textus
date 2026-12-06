// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { editorViewCtx, serializerCtx, type Editor } from "@milkdown/kit/core";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { history, redo, undo } from "@milkdown/kit/prose/history";
import {
  EditorState,
  TextSelection,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { Step } from "@milkdown/kit/prose/transform";
import { createTestEditor } from "../editor-test-kit";
import { computeMatches } from "./find-replace-plugin";
import { pmFind } from "./pm-find";
import { ReplaceEachStep, replaceEachTr } from "./replace-each";
import { historyOf } from "../left-history";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    item: { group: "block", content: "paragraph+" },
    text: { group: "inline" },
  },
  marks: { strong: {} },
});
const p = (...parts: (string | ProseNode)[]) =>
  schema.node(
    "paragraph",
    null,
    parts.map((x) => (typeof x === "string" ? schema.text(x) : x)),
  );
const bold = (text: string) =>
  schema.text(text, [schema.marks.strong.create()]);
const doc = schema.node("doc", null, [
  p("cat and cat"),
  schema.node("item", null, [p("a ", bold("cat"), " here"), p("no match")]),
  p("catcat"),
  p(),
  p("the cat"),
]);

/** Each match replaced by `text` as the find bar did, one insertText each,
 *  last first. */
function oneByOne(state: EditorState, query: string, text: string) {
  const tr = state.tr;
  const { matches } = computeMatches(state.doc, query, true, false);
  for (const m of [...matches].reverse()) tr.insertText(text, m.from, m.to);
  return tr;
}
function together(state: EditorState, query: string, text: string) {
  const { matches } = computeMatches(state.doc, query, true, false);
  return replaceEachTr(
    state,
    matches.map((m) => ({ ...m, text })),
  )!;
}

describe("ReplaceEachStep", () => {
  it.each(["dog", "", "ca"])(
    "makes the document, marks and selection that one step a match makes: %j",
    (text) => {
      const state = EditorState.create({
        doc,
        selection: TextSelection.create(doc, 2, 9),
      });
      const want = oneByOne(state, "cat", text);
      const got = together(state, "cat", text);
      expect(got.steps).toHaveLength(1);
      expect(got.doc.eq(want.doc)).toBe(true);
      expect(got.selection.eq(want.selection)).toBe(true);
    },
  );

  it.each(["kitten", "", "ca"])(
    "maps every position as the steps one by one map it: %j",
    (text) => {
      const state = EditorState.create({ doc });
      const want = oneByOne(state, "cat", text).mapping;
      const got = together(state, "cat", text).mapping;
      for (let pos = 0; pos <= doc.content.size; pos++)
        for (const assoc of [-1, 1]) {
          expect(got.map(pos, assoc)).toBe(want.map(pos, assoc));
          const a = got.mapResult(pos, assoc);
          const b = want.mapResult(pos, assoc);
          expect([
            a.pos,
            a.deleted,
            a.deletedBefore,
            a.deletedAfter,
            a.deletedAcross,
          ]).toEqual([
            b.pos,
            b.deleted,
            b.deletedBefore,
            b.deletedAfter,
            b.deletedAcross,
          ]);
        }
    },
  );

  it("is undone and redone whole, and survives JSON", () => {
    let state = EditorState.create({ doc, plugins: [history()] });
    const apply = (tr: Transaction) => (state = state.apply(tr));
    apply(together(state, "cat", "dog"));
    const replaced = state.doc;
    expect(undo(state, apply)).toBe(true);
    expect(state.doc.eq(doc)).toBe(true);
    expect(redo(state, apply)).toBe(true);
    expect(state.doc.eq(replaced)).toBe(true);
    const step = together(EditorState.create({ doc }), "cat", "dog").steps[0];
    const back = Step.fromJSON(schema, step.toJSON());
    expect(back).toBeInstanceOf(ReplaceEachStep);
    expect(back.apply(doc).doc!.eq(replaced)).toBe(true);
  });

  it("is undone after a change history doesn't keep, mapped past it", () => {
    let state = EditorState.create({ doc, plugins: [history()] });
    const apply = (tr: Transaction) => (state = state.apply(tr));
    apply(together(state, "cat", "dog"));
    apply(state.tr.insertText("new ", 1).setMeta("addToHistory", false));
    expect(undo(state, apply)).toBe(true);
    expect(state.doc.textContent).toBe(`new ${doc.textContent}`);
  });

  it("keeps plain text packed in the history, and a match across marks whole", () => {
    // "ca" plain and "t" bold: the match crosses two text nodes.
    const crossing = schema.node("doc", null, [
      p("cat and cat"),
      p("ca", bold("t"), " here"),
    ]);
    let state = EditorState.create({ doc: crossing, plugins: [history()] });
    const apply = (tr: Transaction) => (state = state.apply(tr));
    apply(together(state, "cat", "dog"));
    let inverse: Step | undefined;
    historyOf(state)!.at.done.items.forEach((item) => {
      inverse = item.step;
    });
    const json = inverse!.toJSON() as { text: string; slices: unknown[] };
    expect(json.text).toBe("catcat");
    expect(json.slices).toHaveLength(1);
    expect(undo(state, apply)).toBe(true);
    expect(state.doc.eq(crossing)).toBe(true);
  });

  it("reads Replace All as undo files before 1.4.10 wrote it", () => {
    const old = {
      stepType: "replaceEach",
      replacements: [
        { from: 1, to: 4, slice: { content: [{ type: "text", text: "dog" }] } },
      ],
    };
    const step = Step.fromJSON(schema, old);
    expect(step.apply(doc).doc!.firstChild!.textContent).toBe("dog and cat");
  });

  it("leaves emptying a whole textblock to the step-by-step path", () => {
    const state = EditorState.create({
      doc: schema.node("doc", null, [p("x")]),
    });
    expect(replaceEachTr(state, [{ from: 1, to: 2, text: "" }])).toBeNull();
  });
});

describe("Replace All in the editor", () => {
  let editor: Editor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("is one step, and one undo, however many matches", async () => {
    const markdown = Array.from(
      { length: 200 },
      (_, i) => `lorem ${i} **lorem** and lorem`,
    ).join("\n\n");
    editor = await createTestEditor(markdown);
    const view = editor.ctx.get(editorViewCtx);
    const run = ((fn: (ctx: Editor["ctx"]) => unknown) =>
      editor!.action(fn)) as Parameters<typeof pmFind>[0];
    const find = pmFind(run);
    const found = find.apply({
      type: "search",
      query: "lorem",
      caseSensitive: false,
      useRegex: false,
    });
    expect(found.matches).toHaveLength(600);
    const steps: number[] = [];
    const dispatch = view.dispatch.bind(view);
    view.dispatch = (tr) => {
      steps.push(tr.steps.length);
      dispatch(tr);
    };
    find.replace(found.matches.map((m) => ({ ...m, text: "ipsum" })));
    expect(steps).toEqual([1]);
    expect(view.state.doc.textContent).not.toContain("lorem");
    expect(view.state.doc.textContent.split("ipsum")).toHaveLength(601);
    undo(view.state, view.dispatch);
    expect(view.state.doc.textContent.split("lorem")).toHaveLength(601);
  });

  it("writes a newline as a line break, a code block's as itself", async () => {
    const markdown = "# a, b\n\none, two\n\n```\nx, y\n```\n\nthree, four\n";
    editor = await createTestEditor(markdown);
    const view = editor.ctx.get(editorViewCtx);
    const run = ((fn: (ctx: Editor["ctx"]) => unknown) =>
      editor!.action(fn)) as Parameters<typeof pmFind>[0];
    const find = pmFind(run);
    const found = find.apply({
      type: "search",
      query: ", ",
      caseSensitive: false,
      useRegex: false,
    });
    const [last, ...rest] = [...found.matches].reverse();
    // One Replace (the last match), then Replace All of the rest.
    find.replace([{ ...last, text: "\n" }]);
    find.replace(rest.reverse().map((m) => ({ ...m, text: "\n" })));
    expect(view.state.doc.toString()).toBe(
      'doc(heading("a b"), paragraph("one", hardbreak, "two"), ' +
        'code_block("x\\ny"), paragraph("three", hardbreak, "four"))',
    );
    expect(editor.ctx.get(serializerCtx)(view.state.doc)).toBe(
      "# a b\n\none\\\ntwo\n\n```\nx\ny\n```\n\nthree\\\nfour\n",
    );
    undo(view.state, view.dispatch);
    undo(view.state, view.dispatch);
    expect(editor.ctx.get(serializerCtx)(view.state.doc)).toBe(markdown);
  });
});
