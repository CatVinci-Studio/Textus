// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { createTestEditor } from "../editor-test-kit";
import { fs } from "../../platform/ipc";
import { standIn } from "../../platform/utils/stand-in";

const editors: Editor[] = [];
const dimmed = (root: HTMLElement) =>
  [...root.querySelectorAll(".wikilink")]
    .filter((link) => link.querySelector(".wikilink-missing"))
    .map((link) => link.textContent);
// The check rests 300 ms after a change: past that on a fake clock, then
// one real turn of the event loop for the answer's promises to settle.
const settled = () => new Promise((resolve) => setImmediate(resolve));
const restOver = async () => {
  await vi.advanceTimersByTimeAsync(300);
  await settled();
};
const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
  vi.restoreAllMocks();
});

it("dims only the links to missing notes, and sends nothing when that stays the same", async () => {
  const asked = vi
    .spyOn(fs, "resolveNoteLinks")
    .mockImplementation(async (_doc, notes) =>
      notes.map((note) => ({ path: `/v/${note}.md`, exists: note !== "Gone" })),
    );
  const editor = await createTestEditor(
    "See [[Here]] and [[Gone]].\n\nend\n",
    {},
    "/v/a.md",
  );
  editors.push(editor);
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  await vi.waitFor(() => expect(dimmed(view.dom)).toEqual(["[[Gone]]"]));
  const sent = vi.spyOn(view, "dispatch");
  fakeClock();
  view.dispatch(view.state.tr.insertText("x", view.state.doc.content.size - 2));
  await restOver();
  // The typing only: the same link stays dimmed, nothing more is sent,
  // and the names, asked in one call, aren't asked again.
  expect(sent).toHaveBeenCalledTimes(1);
  expect(asked).toHaveBeenCalledTimes(1);
  expect(asked.mock.calls[0][1]).toEqual(["Here", "Gone"]);
  expect(dimmed(view.dom)).toEqual(["[[Gone]]"]);
});

it("dims nothing, and leaves no promise unhandled, when the names get no answer", async () => {
  // As with no folder to look in: the backend's shape, or none, per name.
  const asked = vi
    .spyOn(fs, "resolveNoteLinks")
    .mockResolvedValue(
      standIn<Awaited<ReturnType<typeof fs.resolveNoteLinks>>>(null),
    );
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    const editor = await createTestEditor(
      "See [[Nowhere]] and [[Else]].\n",
      {},
      "/v/b.md",
    );
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    await settled();
    expect(dimmed(view.dom)).toEqual([]);
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off("unhandledRejection", unhandled);
  }
});

it("asks again when a note can have come or gone, not when one was only saved", async () => {
  const { farChanged } = await import("../../platform/disk-changes");
  const asked = vi
    .spyOn(fs, "resolveNoteLinks")
    .mockImplementation(async (_doc, notes) =>
      notes.map((note) => ({ path: `/v/${note}.md`, exists: false })),
    );
  const editor = await createTestEditor("See [[Soon]].\n", {}, "/v/c.md");
  editors.push(editor);
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  await vi.waitFor(() => expect(dimmed(view.dom)).toEqual(["[[Soon]]"]));
  const told = (change: object) =>
    farChanged({ dirs: [], files: [], trees: [], all: false, ...change });
  fakeClock();
  // Another document saved where it was: nothing to ask.
  told({
    files: [{ path: "/v/a.md", state: { kind: "present", version: "2" } }],
  });
  await restOver();
  expect(asked).toHaveBeenCalledTimes(1);
  // A file made in a folder: asked again.
  told({ dirs: ["/v"] });
  await restOver();
  expect(asked).toHaveBeenCalledTimes(2);
});
