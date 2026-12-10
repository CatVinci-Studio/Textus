// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { editorViewCtx, schemaCtx, type Editor } from "@milkdown/kit/core";
import { Fragment, Node as ProseNode, Slice } from "@milkdown/kit/prose/model";
import { createTestEditor } from "../../editor/editor-test-kit";
import { useDocumentReporting } from "./useDocumentReporting";

// Every parse made to pair a text with its blocks.
const parses = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../editor/markdown/source-parts", async (load) => {
  const real =
    await load<typeof import("../../editor/markdown/source-parts")>();
  return {
    ...real,
    parseBlocks: (...args: Parameters<typeof real.parseBlocks>) => {
      parses.count++;
      return real.parseBlocks(...args);
    },
  };
});

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

async function editor(markdown: string) {
  const made = await createTestEditor(markdown);
  editors.push(made);
  return made;
}

// Written other than the serializer writes it: kept only by the pairing.
const FILE = "Title\n=====\n\n* one\n* two\n\nSome *text* here.\n";

it("a tab's next editor saves the file as written without parsing it again", async () => {
  const first = await editor(FILE);
  const opened = renderHook(() => useDocumentReporting(FILE, () => {}));
  const kept = first.action((ctx) => {
    const { doc } = ctx.get(editorViewCtx).state;
    opened.result.current.onMounted(ctx, doc);
    expect(opened.result.current.textOf(ctx, doc)).toBe(FILE);
    return opened.result.current.keepSource(doc);
  });
  expect(kept).not.toBeNull();

  // The next editor opens with the document the first left, not its text.
  const next = await editor("");
  const again = renderHook(() => useDocumentReporting(FILE, () => {}));
  const before = parses.count;
  next.action((ctx) => {
    const left = first.ctx.get(editorViewCtx).state.doc.toJSON();
    const doc = ProseNode.fromJSON(ctx.get(schemaCtx), left);
    again.result.current.onMounted(ctx, doc, kept);
    expect(again.result.current.textOf(ctx, doc)).toBe(FILE);
    // An edit is written as one, around blocks kept as the file has them.
    const at = doc.content.size - doc.lastChild!.nodeSize + 1;
    const mine = new Slice(
      Fragment.from(ctx.get(schemaCtx).text("Mine")),
      0,
      0,
    );
    const changed = doc.replace(at, at + 4, mine);
    expect(again.result.current.textOf(ctx, changed)).toBe(
      "Title\n=====\n\n* one\n* two\n\nMine *text* here.\n",
    );
  });
  expect(parses.count).toBe(before);
});

it("a document edited since it opened leaves no pairing", async () => {
  const first = await editor(FILE);
  const opened = renderHook(() => useDocumentReporting(FILE, () => {}));
  first.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    opened.result.current.onMounted(ctx, view.state.doc);
    opened.result.current.textOf(ctx, view.state.doc);
    view.dispatch(view.state.tr.insertText("x", 1));
    expect(opened.result.current.keepSource(view.state.doc)).toBeNull();
  });
});
