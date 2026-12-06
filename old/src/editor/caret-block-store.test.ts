// @vitest-environment jsdom
import { expect, it } from "vitest";
import { caretBlockOf, followCaretBlock } from "./caret-block-store";

it("reads what is on at the caret as the editor draws, and nothing once it goes", () => {
  document.body.innerHTML = `<div class="ProseMirror"><p><strong>bold</strong> plain</p></div>`;
  const editor = document.querySelector(".ProseMirror")!;
  const bold = editor.querySelector("strong")!.firstChild!;
  document.getSelection()!.collapse(bold, 2);
  const follow = followCaretBlock("t1", editor);
  expect(caretBlockOf("t1").bold).toBe(true);
  // A new state drawn with the caret in plain text: read at once.
  document.getSelection()!.collapse(editor.querySelector("p")!.lastChild!, 2);
  follow.drawn();
  expect(caretBlockOf("t1").bold).toBe(false);
  follow.stop();
  expect(caretBlockOf("t1")).toMatchObject({ bold: false, heading: 0 });
});
