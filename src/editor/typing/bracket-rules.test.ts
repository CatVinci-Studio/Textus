// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { closeViews, openView } from "../editor-view-kit";
import { BRACKET_PAIRS } from "./bracket-pairs";

// What the cases (cases/brackets.ts) can't say as keys: every pair of the
// table, a selection across nodes, and a commit the engine also typed.

afterEach(closeViews);

it.each(Object.entries(BRACKET_PAIRS))(
  "puts %s's partner after the caret",
  async (opener, closer) => {
    const t = await openView("");
    t.type(opener);
    expect(t.caretLine()).toBe(`${opener}|${closer}`);
  },
);

it("wraps a selection with formatting in it, keeping the formatting", async () => {
  const t = await openView("a **bold** b");
  t.select(3, t.view.state.doc.firstChild!.content.size - 1);
  t.type("(");
  expect(t.markdown()).toBe("a (**bold**) b");
});

it("doesn't pair twice when a commit also went through handleTextInput", async () => {
  const t = await openView("");
  t.type("(");
  t.view.dom.dispatchEvent(
    new CompositionEvent("compositionend", { data: "(", bubbles: true }),
  );
  await Promise.resolve();
  expect(t.caretLine()).toBe("(|)");
});

it("leaves no partner behind when a committed ) finishes a typed link", async () => {
  // Chromium hands the commit to handleTextInput while still composing,
  // and the link rule takes the ")" and its "(" with the rest.
  const t = await openView("");
  t.type("[百度](http://www.baidu.com");
  t.view.dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  t.type(")");
  t.view.dom.dispatchEvent(
    new CompositionEvent("compositionend", { data: ")", bubbles: true }),
  );
  await Promise.resolve();
  expect(t.markdown()).toBe("[百度](http://www.baidu.com)");
});
