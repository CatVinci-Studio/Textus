// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { TextSelection } from "@milkdown/kit/prose/state";
import { closeViews, openView } from "../editor-view-kit";
import { convertRunClosedBeforeCaret } from "../marks/md-span-blocks";

// What the cases (cases/marks.ts) can't say as keys: a commit that isn't the
// run's own end, and a composition the engine put in the wrong node.

afterEach(closeViews);

it("doesn't convert a closing run the commit didn't end with", async () => {
  const t = await openView();
  t.view.dispatch(t.view.state.tr.insertText("**粘贴**"));
  expect(convertRunClosedBeforeCaret(t.view, "你好")).toBe(false);
});

it("moves IME text pulled into the code beside the caret back out into the bold", async () => {
  // WebKit can draw the caret after the code as inside it, and the
  // composition lands in the code.
  const { view, markdown } = await openView("**a `b`**\n");
  const afterCode = 11; // in the bold, after its "**", "a " and the code
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, afterCode)),
  );
  view.dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  const tr = view.state.tr.insertText("代码", afterCode - 1);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, afterCode + 1)));
  view.dom.dispatchEvent(
    new CompositionEvent("compositionend", { data: "代码", bubbles: true }),
  );
  await Promise.resolve();
  expect(markdown()).toBe("**a `b`代码**");
});
