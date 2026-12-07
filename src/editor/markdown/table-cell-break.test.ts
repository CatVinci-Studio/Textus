// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx, serializerCtx } from "@milkdown/kit/core";
import { createTestEditor } from "../editor-test-kit";

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

describe("a <br> in a table cell", () => {
  async function openTable(markdown: string) {
    const editor = await createTestEditor(markdown);
    editors.push(editor);
    return editor.action((ctx) => ({
      view: ctx.get(editorViewCtx),
      save: () => ctx.get(serializerCtx)(ctx.get(editorViewCtx).state.doc),
    }));
  }
  it("reads a saved <br> back as a break, and writes it as it was", async () => {
    const saved = "| a | b |\n| --- | --- |\n| x<br>y | z<br/>w |\n";
    const { view, save } = await openTable(saved);
    const cells: string[] = [];
    view.state.doc.descendants((node) => {
      if (node.type.name === "paragraph") cells.push(node.toString());
    });
    expect(cells.slice(2)).toEqual([
      'paragraph("x", hardbreak, "y")',
      'paragraph("z", hardbreak, "w")',
    ]);
    expect(save()).toMatch(/\| x<br>y +\| z<br>w \|/);
  });

  it("leaves a <br> with attributes as HTML", async () => {
    const { view } = await openTable(
      '| a |\n| --- |\n| x<br clear="all">y |\n',
    );
    let html = false;
    view.state.doc.descendants((node) => {
      html ||= node.type.name === "html";
    });
    expect(html).toBe(true);
  });
});
