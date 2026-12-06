// @vitest-environment jsdom
import { expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { insertSourceFootnote } from "./source-footnote";

/** A view of `doc`, "|" the caret or "«…»" the selection; after the
 *  footnote, the text with "|" where the caret went. */
function footnoted(doc: string): string {
  const from = doc.search(/[|«]/);
  const text = doc.replace(/[|«»]/g, "");
  const to = doc.includes("»") ? doc.indexOf("»") - 1 : from;
  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      selection: EditorSelection.range(from, to),
    }),
  });
  expect(insertSourceFootnote(view)).toBe(true);
  const out = view.state.doc.toString();
  const at = view.state.selection.main.head;
  view.destroy();
  return `${out.slice(0, at)}|${out.slice(at)}`;
}

it("writes the reference at the caret and its definition at the end", () => {
  expect(footnoted("Some| words.\n")).toBe("Some[^1] words.\n\n[^1]: |");
  expect(footnoted("Words.|")).toBe("Words.[^1]\n\n[^1]: |");
  expect(footnoted("|")).toBe("[^1]\n\n[^1]: |");
});

it("goes after a selection, with the next label", () => {
  expect(footnoted("A[^2] «pick» b\n\n[^2]: x\n\n")).toBe(
    "A[^2] pick[^3] b\n\n[^2]: x\n\n[^3]: |",
  );
});
