// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Editor, editorViewCtx } from "@milkdown/kit/core";
import { closeHistory, undo, undoDepth } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { createTestEditor } from "../editor-test-kit";
import { parseMarkdownSource } from "../markdown/parse-markdown-source";
import {
  readSourceBlocks,
  writePreservingSource,
} from "../markdown/source-preserving";
import { replaceChanged } from "../replace-changed";
import { docHash } from "../undo-file";
import { widthsOf } from "./table-widths-match";
import {
  keptTableWidths,
  moveTableWidths,
  resetTableWidthsForTests,
} from "./table-widths-store";

// No undo files here: only the widths are kept.
vi.mock("../../platform/ipc-files", async (actual) => ({
  ...(await actual<object>()),
  undoFiles: { load: async () => null, save: async () => {} },
}));

const PATH = "/notes/a.md";
const PRICES = "| Item | Price |\n| --- | --- |\n| Tea | 3 |\n";
const PEOPLE = "| Name | Age |\n| --- | --- |\n| Ada | 36 |\n";
const EMPTY = "|  |  |\n| --- | --- |\n|  |  |\n";

const editors: Editor[] = [];
beforeEach(() => {
  localStorage.clear();
  resetTableWidthsForTests();
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(editors.splice(0).map((e) => e.destroy()));
});

async function open(markdown: string, path: string | null = PATH) {
  const editor = await createTestEditor(markdown, {}, path);
  editors.push(editor);
  return { editor, view: editor.ctx.get(editorViewCtx) };
}

/** Closed for good, and this window's own copy forgotten: what the next
 *  editor finds is what was stored. */
async function close(editor: Editor) {
  editors.splice(editors.indexOf(editor), 1);
  await editor.destroy();
  resetTableWidthsForTests();
}

const tables = (doc: ProseNode) => {
  const found: { node: ProseNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "table") found.push({ node, pos });
  });
  return found;
};
const shown = (view: EditorView) =>
  tables(view.state.doc).map(({ node }) => widthsOf(node));

/** Table `index`'s columns dragged to `widths`: one undo step, as a drop. */
function drag(view: EditorView, index: number, widths: number[]) {
  const { node, pos } = tables(view.state.doc)[index]!;
  const { tr } = view.state;
  node.forEach((row, rowAt) =>
    row.forEach((cell, cellAt, column) => {
      tr.setNodeMarkup(pos + 2 + rowAt + cellAt, null, {
        ...cell.attrs,
        colwidth: [widths[column]],
      });
    }),
  );
  view.dispatch(tr);
}

/** `before` opened, its table `index` sized, closed, and `after` opened. */
async function reopened(before: string, index: number, after: string) {
  const first = await open(before);
  drag(first.view, index, [120, 240]);
  await close(first.editor);
  return shown((await open(after)).view);
}

it("shows dragged widths when the document opens again, with nothing to undo or save", async () => {
  const source = `# Shop\n\n|Item|Price|\n|-|-|\n|Tea|3|\n`;
  const first = await open(source);
  drag(first.view, 0, [120, 240]);
  await close(first.editor);
  const { editor, view } = await open(source);
  expect(shown(view)).toEqual([[120, 240]]);
  expect(undoDepth(view.state)).toBe(0);
  // Every cell of a column, not the header's alone.
  tables(view.state.doc)[0]!.node.forEach((row) =>
    expect(row.child(1).attrs.colwidth).toEqual([240]),
  );
  // The file as it was, byte for byte, the edit aside.
  view.dispatch(view.state.tr.insertText("!", 5));
  const doc = view.state.doc;
  const parsed = parseMarkdownSource(editor.ctx, source)!;
  const blocks = readSourceBlocks(editor.ctx, source, parsed)!;
  expect(writePreservingSource(editor.ctx, blocks, doc)).toBe(
    source.replace("Shop", "Shop!"),
  );
});

it("finds its table after edits elsewhere, a move, and edits below its header", async () => {
  const doc = `${PRICES}\n${PEOPLE}`;
  expect(
    await reopened(doc, 0, `New.\n\n${PEOPLE}\nMore.\n\n${PRICES}`),
  ).toEqual([null, [120, 240]]);
  expect(await reopened(doc, 0, `${PRICES}| Jam | 5 |\n\n${PEOPLE}`)).toEqual([
    [120, 240],
    null,
  ]);
});

it("drops the widths rather than guess which table they were", async () => {
  // Its header changed; it gained a column; it is gone.
  expect(await reopened(PRICES, 0, PRICES.replace("Item", "Thing"))).toEqual([
    null,
  ]);
  expect(
    await reopened(
      PRICES,
      0,
      "| Item | Price | Tax |\n|-|-|-|\n| Tea | 3 | 1 |\n",
    ),
  ).toEqual([null]);
  expect(await reopened(PRICES, 0, PEOPLE)).toEqual([null]);
  // Edited where another table has its header: now, or then.
  const jam = PRICES.replace("Tea", "Jam");
  const oil = PRICES.replace("Tea", "Oil");
  expect(await reopened(PRICES, 0, `${jam}\nx\n\n${oil}`)).toEqual([
    null,
    null,
  ]);
  expect(await reopened(`${PRICES}\nx\n\n${jam}`, 0, oil)).toEqual([null]);
  // Blank headers tell nothing.
  expect(
    await reopened(EMPTY, 0, "|  |  |\n| --- | --- |\n| a | b |\n"),
  ).toEqual([null]);
});

it("tells tables with the same header by their text, and twins by their order", async () => {
  const jam = PRICES.replace("Tea", "Jam");
  expect(
    await reopened(`${PRICES}\nx\n\n${jam}`, 1, `${jam}\nx\n\n${PRICES}`),
  ).toEqual([[120, 240], null]);
  const twins = `${EMPTY}\nx\n\n${EMPTY}`;
  expect(await reopened(twins, 1, `Hi.\n\n${twins}`)).toEqual([
    null,
    [120, 240],
  ]);
  // One twin more: which was dragged is unsure.
  expect(await reopened(twins, 1, `${twins}\nx\n\n${EMPTY}`)).toEqual([
    null,
    null,
    null,
  ]);
});

it("forgets widths once the drag is undone", async () => {
  const first = await open(PRICES);
  drag(first.view, 0, [120, 240]);
  await close(first.editor);
  const second = await open(PRICES);
  drag(second.view, 0, [90, 90]);
  undo(second.view.state, second.view.dispatch);
  expect(shown(second.view)).toEqual([[120, 240]]);
  await close(second.editor);
  expect(keptTableWidths(PATH)[0]?.widths).toEqual([120, 240]);

  const other = await open(PEOPLE, "/notes/b.md");
  drag(other.view, 0, [120, 240]);
  undo(other.view.state, other.view.dispatch);
  await close(other.editor);
  expect(keptTableWidths("/notes/b.md")).toEqual([]);
});

it("keeps them as they rest, not only on close, and looking changes nothing", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { view } = await open(PRICES);
  drag(view, 0, [120, 240]);
  expect(keptTableWidths(PATH)).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(keptTableWidths(PATH)[0]?.widths).toEqual([120, 240]);
  // Opened without its table (another branch, say) and closed unedited.
  vi.useRealTimers();
  const other = await open("Nothing here.\n");
  await close(other.editor);
  expect(keptTableWidths(PATH)[0]?.widths).toEqual([120, 240]);
});

it("carries them over a table written again from Markdown, one step to undo", async () => {
  const { editor, view } = await open(`One.\n\n${PRICES}`);
  drag(view, 0, [120, 240]);
  const next = parseMarkdownSource(
    editor.ctx,
    `One, edited.\n\n${PRICES}| Jam | 5 |\n`,
  )!;
  view.dispatch(
    closeHistory(
      replaceChanged(view.state.tr, view.state.doc.content, next.content)!,
    ),
  );
  expect(shown(view)).toEqual([[120, 240]]);
  undo(view.state, view.dispatch);
  expect(view.state.doc.textContent).not.toContain("Jam");
  expect(shown(view)).toEqual([[120, 240]]);
});

it("follows a renamed document, or its folder, and a draft to its first file", async () => {
  const first = await open(PRICES);
  drag(first.view, 0, [120, 240]);
  await close(first.editor);
  moveTableWidths(PATH, "/notes/b.md");
  moveTableWidths("/notes", "/old");
  resetTableWidthsForTests();
  expect(keptTableWidths(PATH)).toEqual([]);
  expect(shown((await open(PRICES, "/old/b.md")).view)).toEqual([[120, 240]]);
  // A name that only starts alike is another document.
  moveTableWidths("/old/b", "/x");
  expect(keptTableWidths("/old/b.md")).toHaveLength(1);
});

it("leaves the text's hash alone, so the undo history kept for it still opens", async () => {
  const { view } = await open(PRICES);
  const hash = docHash(view.state.doc);
  drag(view, 0, [120, 240]);
  expect(docHash(view.state.doc)).toBe(hash);
});

it("reads nothing but valid widths from the store", async () => {
  localStorage.setItem(
    "textus-table-widths",
    JSON.stringify({ [PATH]: [{ widths: ["x"] }, null], "/b.md": 3 }),
  );
  expect(keptTableWidths(PATH)).toEqual([]);
  expect(shown((await open(PRICES)).view)).toEqual([null]);
});
