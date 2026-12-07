// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  rootCtx,
} from "@milkdown/kit/core";
import { withEditorCore } from "../../../editor/editor-extensions";
import { loadSettings } from "../../../platform/prefs/SettingsContext";
import { changesSettled, noteBase } from "../chat/file-changes";
import { createAiFileChangesPlugin } from "./file-changes-plugin";

vi.mock("./file-revisions", () => ({
  keepAsCreated: async () => {},
  keepAsRevisions: async () => {},
  readFileRevisions: async () => ({}),
  updateFileRevisions: async () => {},
}));
vi.mock("mermaid", () => ({
  default: { initialize() {}, render: () => new Promise(() => {}) },
}));

const FILE = "/notes/long.md";
const editors: Editor[] = [];
afterEach(async () => {
  changesSettled(FILE);
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

async function open(markdown: string) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const editor = withEditorCore(
    Editor.make().config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, markdown);
    }),
    {
      settings: { current: loadSettings() },
      docPath: { current: FILE },
      onImagePasteError: () => "",
      requestImageName: async () => null,
    },
  ).use(createAiFileChangesPlugin(() => FILE));
  await editor.create();
  editors.push(editor);
  return { editor, root };
}

const paragraphs = (n: number, changed: Record<number, string> = {}) =>
  Array.from({ length: n }, (_, i) => changed[i] ?? `Paragraph ${i}.`).join(
    "\n\n",
  );

describe("Textus AI's changes to a file, marked in it", () => {
  it("marks each place in a long document, not the whole, and follows typing", async () => {
    // 1,200 blocks a side: past what one table diffs.
    noteBase(FILE, paragraphs(1200));
    const { editor, root } = await open(
      paragraphs(1200, { 10: "Changed early.", 1100: "Changed late." }),
    );
    const marked = () => root.querySelectorAll(".ai-changed-block").length;
    await vi.waitFor(() => expect(marked()).toBe(2));
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.insertText("typed ", 3));
    });
    await vi.waitFor(() => expect(marked()).toBe(3));
    // Putting a place back reads the earlier text as parsed before.
    root.querySelector<HTMLButtonElement>(".ai-change-mark button")!.click();
    await vi.waitFor(() => expect(marked()).toBe(2));
    expect(root.textContent).toContain("Paragraph 0.");
  });
});
