// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { closeViews, openView, type TestView } from "./editor-view-kit";
import { createTestEditor } from "./editor-test-kit";
import { standIn } from "../utils/stand-in";

// A drag selection begun on bold text or a heading selected nothing: the
// caret arriving drew the span's `**` or the heading's `#` under the
// pointer, and the web view started the drag over. While the mouse button
// is held, they wait.

afterEach(closeViews);

const marks = (t: TestView) =>
  [...t.view.dom.querySelectorAll(".enclosure-delimiter, .heading-marker")].map(
    (el) => el.textContent,
  );

/** The button pressed on the text, as a drag selection begins. */
function press(t: TestView) {
  // jsdom has no layout, which ProseMirror's own mouse handling reads.
  if (!("elementFromPoint" in document))
    Object.assign(document, { elementFromPoint: () => null });
  t.view.dom
    .querySelector("p")!
    .dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );
}

const release = (event: Event = new MouseEvent("mouseup")) =>
  window.dispatchEvent(event);

it("a span's ** and a heading's # wait while the mouse button is held", async () => {
  const t = await openView("# Title\n\nSome **bold** words.");
  t.caretAtEnd();
  press(t);
  // Where a drag takes the selection: from the bold word up into the heading.
  t.select(t.caretAt("bold", 2), t.caretAt("Title", 2));
  expect(marks(t)).toEqual([]);
  release();
  expect(marks(t)).toEqual(["# ", "**", "**"]);
});

it("the marks follow the caret at once again after the button is let go", async () => {
  const t = await openView("Some **bold** words.");
  t.caretAt("bold", 2);
  expect(marks(t)).toEqual(["**", "**"]);
  press(t);
  release();
  t.caretAtEnd();
  expect(marks(t)).toEqual([]);
});

it("a move with the button up lets go of a press whose mouseup was never seen", async () => {
  const t = await openView("Some **bold** words.");
  t.caretAtEnd();
  press(t);
  t.caretAt("bold", 2);
  // Still held while it moves: a drag.
  release(new MouseEvent("mousemove", { buttons: 1 }));
  expect(marks(t)).toEqual([]);
  release(new MouseEvent("mousemove", { buttons: 0 }));
  expect(marks(t)).toEqual(["**", "**"]);
});

it("a key typed lets go of such a press, but not Shift held through a drag", async () => {
  const t = await openView("Some **bold** words.");
  t.caretAtEnd();
  press(t);
  t.caretAt("bold", 2);
  release(new KeyboardEvent("keydown", { key: "Shift" }));
  expect(marks(t)).toEqual([]);
  release(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
  expect(marks(t)).toEqual(["**", "**"]);
});

it("another button let go mid-drag keeps the hold, the left one still down", async () => {
  const t = await openView("Some **bold** words.");
  t.caretAtEnd();
  press(t);
  t.caretAt("bold", 2);
  release(new MouseEvent("mouseup", { button: 2, buttons: 1 }));
  expect(marks(t)).toEqual([]);
  release();
  expect(marks(t)).toEqual(["**", "**"]);
});

it("a wikilink's brackets wait too while the button is held", async () => {
  const t = await openView("See [[Note]] here.");
  const hidden = () =>
    t.view.dom.querySelectorAll(".wikilink-source-hidden").length;
  t.caretAtEnd();
  expect(hidden()).toBe(2);
  press(t);
  t.caretAt("Note", 2);
  expect(hidden()).toBe(2);
  release();
  expect(hidden()).toBe(0);
});

it("puts the caret again where it is once a link's source shows around it", async () => {
  const t = await openView("A [link](u) here.");
  t.view.focus();
  Object.defineProperty(t.view, "hasFocus", { value: () => true });
  t.caretAtEnd();
  const placed: Range[] = [];
  const selection = document.getSelection()!;
  const add = selection.addRange.bind(selection);
  selection.addRange = (range: Range) => {
    placed.push(range);
    add(range);
  };
  try {
    // A click into the link: its "[" appears before the caret.
    standIn<{ input: { lastSelectionOrigin: string } }>(
      t.view,
    ).input.lastSelectionOrigin = "pointer";
    t.caretAt("link", 2);
    expect(placed.length).toBeGreaterThan(0);
    // Set again where the browser had it, the same node and offset.
    const shown = document.getSelection()!;
    expect(placed.at(-1)!.startContainer).toBe(shown.anchorNode);
    expect(placed.at(-1)!.startOffset).toBe(shown.anchorOffset);
  } finally {
    selection.addRange = add;
  }
});

// A document just opened: its caret placed by no one, so a block first in it
// (a diagram, a formula) stays drawn, and the first key shows the source
// before it types into it (#801).
it("nothing shows as source until a key, a click or a touch", async () => {
  const t = await openView("# Title\n\nWords.", {}, (markdown, settings) =>
    createTestEditor(markdown, settings, null, { untouched: true }),
  );
  t.select(t.caretAt("Title", 2));
  expect(marks(t)).toEqual([]);
  t.view.dom.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }));
  expect(marks(t)).toEqual(["# "]);
});
