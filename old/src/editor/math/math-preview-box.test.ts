// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { createTestEditor } from "../editor-test-kit";

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

it("shows the preview of the formula being edited only, without searching the page", async () => {
  editor = await createTestEditor("$$\na^2\n$$\n\nbetween\n\n$$\nb^2\n$$\n");
  const view = editor.ctx.get(editorViewCtx);
  const all = view.dom.querySelectorAll.bind(view.dom);
  view.dom.querySelectorAll = ((selector: string) => {
    if (selector.includes("math-float-preview"))
      throw new Error("searched the page for previews");
    return all(selector);
  }) as typeof view.dom.querySelectorAll;
  const formulas: number[] = [];
  let between = 0;
  view.state.doc.forEach((node, pos) => {
    if (node.type.name === "math_block") formulas.push(pos);
    if (node.textContent === "between") between = pos;
  });
  expect(formulas).toHaveLength(2);
  const shown = () =>
    [...all<HTMLElement>(".math-float-preview")].filter((b) => !b.hidden);
  const caretIn = (pos: number) =>
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 2)),
    );
  caretIn(formulas[0]);
  const first = shown();
  expect(first).toHaveLength(1);
  caretIn(formulas[1]);
  expect(shown()).toHaveLength(1);
  expect(shown()[0]).not.toBe(first[0]);
  caretIn(between);
  expect(shown()).toHaveLength(0);
});
