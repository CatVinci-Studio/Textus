// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../platform/prefs/settings-table";
import { resolveStrings } from "../../platform/i18n/strings";
import { fs } from "../../platform/ipc";
import { DocSourceEditor } from "./DocSourceEditor";
import { sourceViewAt } from "./source-view-registry";
import { storedMarkdown } from "../images/image-store";
import { undo } from "@codemirror/commands";
import { registerPathCompletion } from "../../panels/files/path-completion";
import { setWindowFolderSource } from "../../platform/window-folder";
import {
  INSERT_MARKDOWN_EVENT,
  sendAppEvent,
} from "../../platform/utils/events";
import { standIn } from "../../platform/utils/stand-in";

// jsdom has no layout: CodeMirror measures a line with the range's rects, and
// a focus schedules that measure for the next frame.
beforeAll(() => {
  Range.prototype.getClientRects = () =>
    standIn<DOMRectList>({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    });
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

vi.mock("../../platform/ipc", () => ({
  fs: { savePastedImage: vi.fn(), indexFolder: vi.fn() },
}));
// jsdom lays nothing out, so no editor reads as the one on screen.
vi.mock("../editor-in-use", () => ({ editorInUse: () => true }));
vi.mock("../../platform/prefs/SettingsContext", () => ({
  useSettings: () => ({
    settings: { ...DEFAULT_SETTINGS, imageNamingMode: "auto" },
    t: resolveStrings("en"),
  }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function paste(el: HTMLElement, files: File[]) {
  fireEvent.paste(el, {
    clipboardData: {
      items: files.map((file) => ({ kind: "file", getAsFile: () => file })),
      files,
      getData: () => "",
    },
  });
}

it("stores a pasted picture and writes it at the caret", async () => {
  vi.mocked(fs.savePastedImage).mockResolvedValue({
    src: "assets/shot 1.png",
  } as never);
  const onChange = vi.fn();
  const { container } = render(
    <DocSourceEditor
      docPath="/notes/a.md"
      value="ab"
      typewriter={false}
      onChange={onChange}
    />,
  );
  const view = sourceViewAt(container)!.view;
  view.dispatch({ selection: { anchor: 1 } });
  paste(container.querySelector(".cm-content")!, [
    new File(["x"], "shot.png", { type: "image/png" }),
  ]);
  await waitFor(
    () => expect(onChange).toHaveBeenCalledWith("a![](<assets/shot 1.png>)b"),
    // The store arrives through a dynamic import, slow on a busy machine.
    { timeout: 5000 },
  );
  // Its bytes as they came, never turned into base64 for the save.
  expect(fs.savePastedImage).toHaveBeenCalledWith(
    "/notes/a.md",
    expect.any(Blob),
    "png",
    DEFAULT_SETTINGS.imageFolder,
    null,
  );
});

it("writes the embed an Obsidian vault asks for instead of a Markdown image", async () => {
  vi.mocked(fs.savePastedImage).mockResolvedValue({
    src: "../shot.png",
    embed: "![[shot.png]]",
  } as never);
  const onChange = vi.fn();
  const { container } = render(
    <DocSourceEditor
      docPath="/vault/notes/a.md"
      value=""
      typewriter={false}
      onChange={onChange}
    />,
  );
  paste(container.querySelector(".cm-content")!, [
    new File(["x"], "shot.png", { type: "image/png" }),
  ]);
  await waitFor(() => expect(onChange).toHaveBeenCalledWith("![[shot.png]]"), {
    timeout: 5000,
  });
});

it("leaves a paste without pictures to CodeMirror", () => {
  const onChange = vi.fn();
  const { container } = render(
    <DocSourceEditor
      docPath="/notes/a.md"
      value=""
      typewriter={false}
      onChange={onChange}
    />,
  );
  paste(container.querySelector(".cm-content")!, []);
  expect(fs.savePastedImage).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

it("writes a src with a space or a bracket in angle brackets", () => {
  expect(storedMarkdown({ src: "assets/a.png" })).toBe("![](assets/a.png)");
  expect(storedMarkdown({ src: "assets/a b.png" })).toBe(
    "![](<assets/a b.png>)",
  );
  expect(storedMarkdown({ src: "assets/a(1).png" })).toBe(
    "![](<assets/a(1).png>)",
  );
  // A vault that writes wiki links has its own.
  expect(storedMarkdown({ src: "a.png", embed: "![[a.png]]" })).toBe(
    "![[a.png]]",
  );
});

it("completes a picture's path from the folder, the pick one undo step", async () => {
  vi.mocked(fs.indexFolder).mockResolvedValue({
    files: [
      { path: "/notes/b.md", rel: "b.md" },
      { path: "/notes/assets/a b.png", rel: "assets/a b.png" },
    ],
    truncated: false,
  });
  setWindowFolderSource(() => "/notes");
  const stop = registerPathCompletion({
    image: () => "Images",
    link: () => "Files",
  });
  try {
    const { container } = render(
      <DocSourceEditor
        docPath="/notes/a.md"
        value=""
        typewriter={false}
        onChange={() => {}}
      />,
    );
    const view = sourceViewAt(container)!.view;
    view.dispatch({
      changes: { from: 0, insert: "![](" },
      selection: { anchor: 4 },
    });
    const label = () =>
      document.querySelector(".completion-list:not([hidden]) .completion-label")
        ?.textContent;
    await waitFor(() => expect(label()).toBe("assets/a b.png"));
    fireEvent.keyDown(view.contentDOM, { key: "Enter" });
    expect(view.state.doc.toString()).toBe("![](assets/a%20b.png)");
    undo(view);
    expect(view.state.doc.toString()).toBe("![](");
  } finally {
    stop();
    setWindowFolderSource(null);
  }
});

it("puts Markdown sent to the document in at the caret, as its own undo step", () => {
  const { container } = render(
    <DocSourceEditor
      docPath="/notes/a.md"
      value="see "
      typewriter={false}
      onChange={() => {}}
    />,
  );
  const view = sourceViewAt(container)!.view;
  view.dispatch({
    changes: { from: 4, insert: "x" },
    selection: { anchor: 5 },
  });
  sendAppEvent(INSERT_MARKDOWN_EVENT, "[b](b.md)");
  expect(view.state.doc.toString()).toBe("see x[b](b.md)");
  undo(view);
  expect(view.state.doc.toString()).toBe("see x");
});
