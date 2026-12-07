// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { TextSelection } from "@milkdown/kit/prose/state";
import { closeViews, openView, shownTextOf } from "../editor-view-kit";
import { textWithPositions } from "../text-positions";
import { locateOwnNote, storedOwnNote } from "../notes/own-notes";

// Inline code holds its source, backticks included; they are hidden while
// the caret is away, and editing them is editing text.

afterEach(closeViews);

const open = (markdown = "") => openView(markdown, { enableCompletion: false });

const codeOf = (t: Awaited<ReturnType<typeof open>>) => {
  const found: string[] = [];
  t.view.state.doc.descendants((node) => {
    if (node.type.name === "md_code_span") found.push(node.textContent);
  });
  return found;
};

const caret = (t: Awaited<ReturnType<typeof open>>, pos: number) =>
  t.view.dispatch(
    t.view.state.tr.setSelection(TextSelection.create(t.view.state.doc, pos)),
  );

it("holds its backticks as text, hidden while the caret is away and shown on it", async () => {
  const t = await open("run `npm` now\n");
  expect(codeOf(t)).toEqual(["`npm`"]);
  caret(t, 1);
  const code = () => t.view.dom.querySelector("code")!;
  expect(shownTextOf(code())).toBe("npm");
  expect(code().querySelectorAll(".link-source-hidden")).toHaveLength(2);
  t.caretAt("npm", 1);
  expect(code().querySelectorAll(".link-source-hidden")).toHaveLength(0);
  expect(code().querySelectorAll(".link-source-syntax")).toHaveLength(2);
  expect(t.markdown()).toBe("run `npm` now");
});

it("typed with backticks, it is code, and saves as written", async () => {
  const t = await open();
  t.type("run `npm i` now");
  expect(codeOf(t)).toEqual(["`npm i`"]);
  expect(t.markdown()).toBe("run `npm i` now");
});

it("one backtick opens a shell the caret is in; left empty, the shell goes", async () => {
  const t = await open("a\n");
  t.caretAtEnd();
  t.type(" `");
  expect(codeOf(t)).toEqual(["``"]);
  // The caret's own node is the code: between its two backticks.
  expect(t.caretLine()).toBe("`|`");
  t.type("x");
  expect(codeOf(t)).toEqual(["`x`"]);
  const again = await open("a\n\nend\n");
  again.caretAt("a", 1);
  again.type(" `");
  expect(codeOf(again)).toEqual(["``"]);
  again.caretAt("end", 1);
  expect(codeOf(again)).toEqual([]);
  expect(again.markdown()).toBe("a \n\nend");
});

it("Backspace in an empty shell, or right after it, takes the whole shell", async () => {
  const t = await open("a\n");
  t.caretAtEnd();
  t.type(" `");
  expect(t.press("Backspace")).toBe(true);
  expect(codeOf(t)).toEqual([]);
  expect(t.caretLine()).toBe("a |");
});

it("text typed at an edge of it moves out of it", async () => {
  const t = await open("a `b` c\n");
  const start = t.caretAt("`b`", 0);
  t.view.dispatch(t.view.state.tr.insertText("x", start));
  expect(codeOf(t)).toEqual(["`b`"]);
  expect(t.markdown()).toBe("a x`b` c");
  const end = t.caretAt("`b`", 3);
  t.view.dispatch(t.view.state.tr.insertText("y", end));
  expect(codeOf(t)).toEqual(["`b`"]);
  expect(t.markdown()).toBe("a x`b`y c");
  expect(t.caretLine()).toBe("a x`b`y| c");
});

it("a backtick deleted leaves the rest as the text it now is", async () => {
  const t = await open("a `bc` d\n");
  const at = t.caretAt("`bc`", 1);
  t.view.dispatch(t.view.state.tr.delete(at - 1, at));
  expect(codeOf(t)).toEqual([]);
  expect(t.caretLine()).toBe("a |bc` d");
  // Typed again, it is code again.
  t.type("`");
  expect(codeOf(t)).toEqual(["`bc`"]);
});

it("Backspace right after it deletes its closing backtick", async () => {
  const t = await open("a `bc`\n");
  t.caretAtEnd();
  expect(t.press("Backspace")).toBe(true);
  expect(codeOf(t)).toEqual([]);
  expect(t.caretLine()).toBe("a `bc|");
});

it("a backtick typed in its code stays code, written with more backticks", async () => {
  const t = await open("a `bc` d\n");
  t.caretAt("`bc`", 2);
  t.type("`");
  expect(codeOf(t)).toEqual(["``b`c``"]);
  expect(t.caretLine()).toBe("``b`|c``");
  expect(t.markdown()).toBe("a ``b`c`` d");
});

it("a backtick typed at its code's end steps out of it", async () => {
  const t = await open("a `bc` d\n");
  t.caretAt("`bc`", 3);
  t.type("`");
  expect(codeOf(t)).toEqual(["`bc`"]);
  expect(t.caretLine()).toBe("a `bc`| d");
});

it("Left and Right pass its edge in one step", async () => {
  const t = await open("a `bc` d\n");
  const start = t.caretAt("`bc`", 0) - 1;
  caret(t, start);
  expect(t.press("ArrowRight")).toBe(true);
  expect(t.view.state.selection.from).toBe(start + 2);
  caret(t, start + 6);
  expect(t.press("ArrowLeft")).toBe(true);
  expect(t.view.state.selection.from).toBe(start + 4);
});

it("all its code deleted leaves a shell to type in", async () => {
  const t = await open("a `bc` d\n");
  const at = t.caretAt("`bc`", 1);
  t.select(at, at + 2);
  expect(t.press("Backspace")).toBe(true);
  expect(codeOf(t)).toEqual(["``"]);
  expect(t.caretLine()).toBe("`|`");
});

it("find reads across it without its backticks", async () => {
  const t = await open("run `npm` now\n");
  const { doc } = t.view.state;
  const read = textWithPositions(doc, 0, doc.content.size);
  expect(read.text).toBe("run npm now");
  const at = read.text.indexOf("npm");
  expect(doc.textBetween(read.pos(at), read.pos(at + 2) + 1)).toBe("npm");
});

it("a note kept on words around code is found again by the same words", async () => {
  const t = await open("please run `npm` now, then stop\n");
  const { doc } = t.view.state;
  const read = textWithPositions(doc, 0, doc.content.size);
  const at = read.text.indexOf("run npm now");
  const note = {
    id: "n",
    comment: "c",
    from: read.pos(at),
    to: read.pos(at + 10) + 1,
  };
  const stored = storedOwnNote(doc, note as never);
  // As 1.4.11 kept it: the code's text, no backticks.
  expect(stored.anchor).toBe("run npm now");
  expect(locateOwnNote(doc, stored)).toEqual({ from: note.from, to: note.to });
});

it("a heading's id reads its code without the backticks", async () => {
  const t = await open("# The `npm` tool\n\n[go](#the-npm-tool)\n");
  expect(t.view.dom.querySelector("h1")?.id).toBe("the-npm-tool");
});

it("Backspace on the one character after it deletes that character alone", async () => {
  // Left to the browser, the hidden closing backtick went with it.
  const t = await open("a `bc`y d\n");
  t.caretAt("y d", 1);
  expect(t.press("Backspace")).toBe(true);
  expect(codeOf(t)).toEqual(["`bc`"]);
  expect(t.markdown()).toBe("a `bc` d");
  const u = await open("a x`bc` d\n");
  u.caretAt("a x", 2);
  expect(u.press("Delete")).toBe(true);
  expect(u.markdown()).toBe("a `bc` d");
});
