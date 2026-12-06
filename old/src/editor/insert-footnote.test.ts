// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { editorViewCtx, serializerCtx, type Editor } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { createTestEditor } from "./editor-test-kit";
import { insertFootnote, nextFootnoteLabel } from "./insert-footnote";

vi.mock("mermaid", () => ({
  default: { initialize() {}, render: () => new Promise(() => {}) },
}));
const css = (globalThis.CSS ?? {}) as { escape?: (value: string) => string };
css.escape ??= (value) => value.replace(/["\\]/g, "\\$&");
(globalThis as { CSS?: unknown }).CSS = css;

const editors: Editor[] = [];
afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy();
});

async function open(markdown: string): Promise<Editor> {
  const editor = await createTestEditor(markdown);
  editors.push(editor);
  return editor;
}

/** The editor on `markdown`, the caret at the end of its text `at`. */
async function viewAt(markdown: string, at: string): Promise<EditorView> {
  const view = (await open(markdown)).ctx.get(editorViewCtx);
  let pos = -1;
  view.state.doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text!.includes(at))
      pos = p + node.text!.indexOf(at) + at.length;
  });
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)),
  );
  return view;
}

const saved = (editor: Editor) =>
  editor.ctx.get(serializerCtx)(editor.ctx.get(editorViewCtx).state.doc).trim();

describe("insertFootnote", () => {
  it("puts the reference at the caret and the caret in its note at the end", async () => {
    const view = await viewAt("Some words here.\n\nLast line.\n", "Some");
    expect(insertFootnote(view)).toBe(true);
    view.dispatch(view.state.tr.insertText("The note"));
    expect(saved(editors[0]!)).toBe(
      "Some[^1] words here.\n\nLast line.\n\n[^1]: The note",
    );
  });

  it("takes the label after the highest one in use", async () => {
    const view = await viewAt(
      "One[^1] two[^3] three.\n\n[^1]: a\n\n[^3]: b\n",
      "three",
    );
    expect(insertFootnote(view)).toBe(true);
    view.dispatch(view.state.tr.insertText("c"));
    expect(saved(editors[0]!)).toBe(
      "One[^1] two[^3] three[^4].\n\n[^1]: a\n\n[^3]: b\n\n[^4]: c",
    );
  });

  it("goes after a selection, leaving its text", async () => {
    const view = await viewAt("Pick this word.\n", "Pick");
    const { from } = view.state.selection;
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, from + 1, from + 5),
      ),
    );
    expect(insertFootnote(view)).toBe(true);
    view.dispatch(view.state.tr.insertText("n"));
    expect(saved(editors[0]!)).toBe("Pick this[^1] word.\n\n[^1]: n");
  });

  it("reads back from the saved Markdown as the same footnote", async () => {
    const view = await viewAt("Text.\n", "Text");
    insertFootnote(view);
    view.dispatch(view.state.tr.insertText("Note"));
    const markdown = saved(editors[0]!);
    const reread = await open(markdown);
    const names: string[] = [];
    reread.ctx.get(editorViewCtx).state.doc.descendants((node) => {
      if (node.type.name.startsWith("footnote")) names.push(node.type.name);
    });
    expect(names).toEqual(["footnote_reference", "footnote_definition"]);
    expect(saved(reread)).toBe(markdown);
  });

  it("does nothing in a code block", async () => {
    const view = await viewAt("```\ncode here\n```\n", "code");
    const before = view.state.doc;
    expect(insertFootnote(view)).toBe(false);
    expect(view.state.doc.eq(before)).toBe(true);
  });
});

describe("nextFootnoteLabel", () => {
  it("counts on from the highest number, past named labels", () => {
    expect(nextFootnoteLabel([])).toBe("1");
    expect(nextFootnoteLabel(["2", "note", "10"])).toBe("11");
    expect(nextFootnoteLabel(["note"])).toBe("1");
  });
});
