// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { Editor, editorViewCtx } from "@milkdown/kit/core";
import { configureEditorRoot, withEditorCore } from "./editor-extensions";
import { loadSettings } from "../platform/prefs/SettingsContext";

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

it("turns the browser's spellcheck off in every rich editor, as source mode does", async () => {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const editor = withEditorCore(
    Editor.make().config((ctx) =>
      configureEditorRoot(ctx, root, "teh `fnord()`\n", () => "Document"),
    ),
    {
      settings: { current: loadSettings() },
      docPath: { current: null },
      onImagePasteError: () => "",
      requestImageName: async () => null,
    },
  );
  editors.push(editor);
  await editor.create();
  const dom = editor.action((ctx) => ctx.get(editorViewCtx).dom);
  expect(dom.getAttribute("spellcheck")).toBe("false");
  // Nothing inside turns it back on.
  expect(dom.querySelector('[spellcheck="true"]')).toBeNull();
});
