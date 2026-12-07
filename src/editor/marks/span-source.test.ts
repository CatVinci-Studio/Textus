// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { TextSelection } from "@milkdown/kit/prose/state";
import { closeViews, openView, shownTextOf } from "../editor-view-kit";
import { textWithPositions } from "../text-positions";
import { shownText } from "../markdown/link-source";
import { isSpan, spanInner } from "./span-source";

// Bold, italic and the other spans hold their delimiters as text at the
// two ends of their content; they are hidden while the caret is away, and
// editing them is editing text.

afterEach(closeViews);

const open = (markdown = "") => openView(markdown, { enableCompletion: false });
type View = Awaited<ReturnType<typeof open>>;

/** Each span's content as text, outermost first. */
const spansOf = (t: View) => {
  const found: string[] = [];
  t.view.state.doc.descendants((node) => {
    if (isSpan(node)) found.push(node.textContent);
  });
  return found;
};

const caret = (t: View, pos: number) =>
  t.view.dispatch(
    t.view.state.tr.setSelection(TextSelection.create(t.view.state.doc, pos)),
  );

/** Where the first span starts. */
const spanAt = (t: View) => {
  let at = -1;
  t.view.state.doc.descendants((node, pos) => {
    if (at < 0 && isSpan(node)) at = pos;
  });
  return at;
};

it("holds its delimiters as text, hidden while the caret is away and shown on it", async () => {
  const t = await open("a **bold** and *it* ~~gone~~ ==hi== H~2~O x^2^\n\nend");
  expect(spansOf(t)).toEqual([
    "**bold**",
    "*it*",
    "~~gone~~",
    "==hi==",
    "~2~",
    "^2^",
  ]);
  t.caretAt("end", 1);
  const strong = () => t.view.dom.querySelector("strong")!;
  expect(shownTextOf(strong())).toBe("bold");
  expect(strong().querySelectorAll(".link-source-hidden")).toHaveLength(2);
  t.caretAt("**bold**", 4);
  expect(strong().querySelectorAll(".link-source-hidden")).toHaveLength(0);
  expect(strong().querySelectorAll(".link-source-syntax")).toHaveLength(2);
  expect(t.markdown()).toBe(
    "a **bold** and *it* ~~gone~~ ==hi== H~2~O x^2^\n\nend",
  );
});

it("bold-italic shows as one run of three, nested or one span", async () => {
  const t = await open("a ***both*** b\n\nend");
  // A file's "***both***" reads as italic around bold.
  expect(spansOf(t)).toEqual(["***both***", "**both**"]);
  t.caretAt("end", 1);
  expect(shownTextOf(t.view.dom.querySelector("p"))).toBe("a both b");
  // The caret beside the outer one shows the inner one's with it.
  caret(t, spanAt(t));
  expect(t.view.dom.querySelectorAll(".link-source-hidden")).toHaveLength(0);
  expect(t.markdown()).toBe("a ***both*** b\n\nend");
});

it("a delimiter deleted with Backspace or Delete goes whole, and the rest is text", async () => {
  const t = await open("a **bold** b");
  const at = spanAt(t);
  // Right after the span: its closing "**".
  caret(t, at + 10);
  expect(t.press("Backspace")).toBe(true);
  expect(spansOf(t)).toEqual([]);
  expect(t.caretLine()).toBe("a **bold| b");
  // Typed again, it is bold again.
  t.type("**");
  expect(spansOf(t)).toEqual(["**bold**"]);

  // Right before it: its opening "**".
  caret(t, spanAt(t));
  expect(t.press("Delete")).toBe(true);
  expect(spansOf(t)).toEqual([]);
  expect(t.caretLine()).toBe("a |bold** b");
});

it("Backspace at the start of what it holds takes the opening delimiter", async () => {
  const t = await open("a **bold** b");
  caret(t, spanAt(t) + 3);
  expect(t.press("Backspace")).toBe(true);
  expect(spansOf(t)).toEqual([]);
  expect(t.caretLine()).toBe("a |bold** b");
});

it("an empty shell goes whole on Backspace, and when the caret leaves it", async () => {
  const t = await open("a\n\nend");
  t.caretAt("a", 1);
  t.type(" *");
  expect(spansOf(t)).toEqual(["**"]);
  expect(t.press("Backspace")).toBe(true);
  expect(spansOf(t)).toEqual([]);
  t.type("*");
  expect(spansOf(t)).toEqual(["**"]);
  t.caretAt("end", 1);
  expect(spansOf(t)).toEqual([]);
  expect(t.markdown()).toBe("a \n\nend");
});

it("text typed outside a delimiter moves out of the span", async () => {
  const t = await open("a **bold** b");
  const at = spanAt(t);
  // Inside it, before its opening "**".
  t.view.dispatch(t.view.state.tr.insertText("x", at + 1));
  expect(spansOf(t)).toEqual(["**bold**"]);
  expect(t.markdown()).toBe("a x**bold** b");
  // Inside it, after its closing "**".
  const end = spanAt(t) + 9;
  t.view.dispatch(t.view.state.tr.insertText("y", end));
  expect(spansOf(t)).toEqual(["**bold**"]);
  expect(t.markdown()).toBe("a x**bold**y b");
});

it("a deletion from inside it to outside it leaves what is left bold", async () => {
  const t = await open("a **bold** more");
  const at = spanAt(t);
  // From after "bo" to after " mo".
  t.view.dispatch(t.view.state.tr.delete(at + 5, at + 13));
  expect(spansOf(t)).toEqual(["**bo**"]);
  expect(t.markdown()).toBe("a **bo**re");
  const u = await open("more **bold** b");
  const start = spanAt(u);
  u.view.dispatch(u.view.state.tr.delete(start - 3, start + 5));
  expect(spansOf(u)).toEqual(["**ld**"]);
  expect(u.markdown()).toBe("mo**ld** b");
});

it("a delimiter edited in part leaves the span as text", async () => {
  const t = await open("a **bold** b");
  const at = spanAt(t);
  t.view.dispatch(t.view.state.tr.delete(at + 1, at + 2));
  expect(spansOf(t)).toEqual([]);
  expect(shownTextOf(t.view.dom.querySelector("p"))).toBe("a *bold** b");
});

it("all it holds deleted leaves a shell to type in", async () => {
  const t = await open("a **bold** b");
  const at = spanAt(t);
  t.select(at + 3, at + 7);
  expect(t.press("Backspace")).toBe(true);
  expect(spansOf(t)).toEqual(["****"]);
  t.type("x");
  expect(t.markdown()).toBe("a **x** b");
});

it("Left and Right pass a delimiter in one step", async () => {
  const t = await open("a **bold** b");
  const at = spanAt(t);
  caret(t, at);
  expect(t.press("ArrowRight")).toBe(true);
  expect(t.view.state.selection.from).toBe(at + 3);
  // From the end of its words, out past its closing "**".
  caret(t, at + 7);
  expect(t.press("ArrowRight")).toBe(true);
  expect(t.view.state.selection.from).toBe(at + 10);
  expect(t.press("ArrowLeft")).toBe(true);
  expect(t.view.state.selection.from).toBe(at + 7);
});

it("find, a heading's id and a copy read it without its delimiters", async () => {
  const t = await open("# The **big** *idea*\n\nsay **so** now");
  const { doc } = t.view.state;
  expect(textWithPositions(doc, 0, doc.content.size).text).toBe(
    "The big ideasay so now",
  );
  expect(shownText(doc.firstChild!)).toBe("The big idea");
  expect(t.view.dom.querySelector("h1")?.id).toBe("the-big-idea");
  const { dom } = t.view.serializeForClipboard(doc.slice(0, doc.content.size));
  expect(dom.querySelector("strong")?.textContent).toBe("big");
  expect(dom.querySelector("em")?.textContent).toBe("idea");
});

it("a part of bold dropped in elsewhere is bold of its own", async () => {
  const t = await open("a **bold** b\n\nend");
  const at = spanAt(t);
  // As a drag takes it, from the middle of the bold to past it: the span
  // open at its start, "ld" and its closing delimiter in it.
  const { content } = t.view.state.doc.slice(at + 5, at + 11);
  expect(isSpan(content.firstChild!)).toBe(true);
  expect(content.firstChild!.textContent).toBe("ld**");
  expect(spanInner(content.firstChild!).textBetween(0, 2)).toBe("ld");
  const end = t.caretAt("end", 3);
  t.view.dispatch(t.view.state.tr.insert(end, content));
  expect(t.markdown()).toBe("a **bold** b\n\nend**ld**");
});
