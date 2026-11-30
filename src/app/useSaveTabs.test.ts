// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveFolder, useSaveTabs } from "./useSaveTabs";
import { movedPictures } from "./useSaveWrites";
import { setUiState } from "../storage/ui-state";
import { useTabState } from "./tabs/useTabState";
import { fs } from "../platform/ipc";
import { ownError } from "../utils/error-text";
import {
  showChoice,
  showConfirm,
  showMessage,
} from "../engine/controls/app-dialog";
import en from "../i18n/locales/en";
import type { DocTab } from "../document/doc-tabs";
import type { Strings } from "../i18n/strings";

vi.mock("../platform/ipc", () => ({
  fs: {
    fileMtimeMs: vi.fn(),
    readTextFile: vi.fn(),
    writeTextFile: vi.fn(),
    createTextFile: vi.fn(),
    saveFileDialog: vi.fn(),
    migrateDraftImages: vi.fn(),
    renameEntry: vi.fn(),
  },
  session: { addRecentFile: vi.fn() },
}));
vi.mock("../engine/controls/app-dialog", () => ({
  showChoice: vi.fn(),
  showConfirm: vi.fn(),
  showMessage: vi.fn(),
}));

const doc: DocTab = {
  id: "a",
  path: "/notes/a.md",
  content: "edited\nline",
  savedContent: "original",
  diskMtime: 1,
  sourceMode: false,
  reloadKey: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fs.readTextFile).mockResolvedValue("original\r\n");
  vi.mocked(fs.writeTextFile).mockResolvedValue(undefined);
  vi.mocked(fs.createTextFile).mockResolvedValue(undefined);
});
afterEach(cleanup);

function setup(
  tab: DocTab,
  folder: string | null = null,
  aiTitleFor?: (tab: DocTab) => string | null,
) {
  const { result } = renderHook(() => {
    const tabState = useTabState();
    const saves = useSaveTabs({
      tabState,
      t: en as Strings,
      autoSuggestFilename: true,
      imageFolder: "assets",
      folder,
      aiTitleFor,
    });
    return { tabState, ...saves };
  });
  act(() => {
    result.current.tabState.setTabs([tab]);
  });
  return result;
}

describe("autosaveTab", () => {
  it("writes through File > Save's writer and marks the tab saved", async () => {
    vi.mocked(fs.fileMtimeMs).mockResolvedValueOnce(1).mockResolvedValue(2);
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("saved");
    });
    // The file's own line endings, as a manual save keeps them.
    expect(fs.writeTextFile).toHaveBeenCalledWith(
      "/notes/a.md",
      "edited\r\nline",
    );
    expect(result.current.tabState.tabs[0]).toMatchObject({
      savedContent: "edited\nline",
      diskMtime: 2,
    });
  });

  describe("an untitled document", () => {
    const draft: DocTab = {
      ...doc,
      path: null,
      content: "# Trip plan\n\nday one",
      savedContent: "",
      diskMtime: null,
    };
    const onDisk = (taken: string[]) => {
      vi.mocked(fs.fileMtimeMs).mockImplementation(async (p) =>
        taken.includes(p) ? 7 : null,
      );
      vi.mocked(fs.createTextFile).mockImplementation(async (p) => {
        if (taken.includes(p)) throw new Error(ownError("exists"));
      });
    };
    // A new file: written with the editor's own line endings.
    beforeEach(() => {
      vi.mocked(fs.readTextFile).mockRejectedValue(new Error("not found"));
    });

    it("is saved into the open folder under its heading, without a dialog", async () => {
      onDisk(["/work/Trip plan.md"]);
      const result = setup(draft, "/work");
      await act(async () => {
        expect(await result.current.autosaveTab("a")).toBe("saved");
      });
      expect(fs.saveFileDialog).not.toHaveBeenCalled();
      // The taken name is numbered, never overwritten.
      expect(fs.writeTextFile).toHaveBeenCalledWith(
        "/work/Trip plan 2.md",
        draft.content,
      );
      expect(result.current.tabState.tabs[0]).toMatchObject({
        path: "/work/Trip plan 2.md",
        savedContent: draft.content,
      });
    });

    it("stays a draft with no folder open, or nothing in it", async () => {
      onDisk([]);
      const nowhere = setup(draft);
      const blank = setup({ ...draft, content: " \n" }, "/work");
      await act(async () => {
        expect(await nowhere.current.autosaveTab("a")).toBe("skipped");
        expect(await blank.current.autosaveTab("a")).toBe("skipped");
      });
      expect(fs.writeTextFile).not.toHaveBeenCalled();
    });

    it("is named by the AI's title when it has no heading", async () => {
      onDisk([]);
      const untitled = {
        ...draft,
        content: "some thoughts on the garden\n\nmore",
      };
      const result = setup(untitled, "/work", () => "Spring garden");
      await act(async () => {
        await result.current.autosaveTab("a");
      });
      expect(fs.writeTextFile).toHaveBeenCalledWith(
        "/work/Spring garden.md",
        untitled.content,
      );
    });

    it("has its file follow the title until it is named by hand", async () => {
      onDisk([]);
      vi.mocked(fs.renameEntry).mockImplementation(
        async (_from, name) => `/work/${name}`,
      );
      const result = setup(draft, "/work");
      await act(async () => {
        await result.current.autosaveTab("a");
      });
      const retitle = (content: string) =>
        act(() => result.current.tabState.updateTab("a", { content }));
      retitle("# Kyoto trip\n\nday one");
      await act(async () => {
        expect(await result.current.autosaveTab("a")).toBe("saved");
      });
      expect(fs.renameEntry).toHaveBeenCalledWith(
        "/work/Trip plan.md",
        "Kyoto trip.md",
      );
      expect(result.current.tabState.tabs[0].path).toBe("/work/Kyoto trip.md");

      // Saved As: the user chose the name, and it stays.
      vi.mocked(fs.saveFileDialog).mockResolvedValue("/work/Mine.md");
      await act(async () => {
        await result.current.saveTabAs("a");
      });
      retitle("# Osaka\n\nday one");
      await act(async () => {
        await result.current.autosaveTab("a");
      });
      expect(fs.renameEntry).toHaveBeenCalledTimes(1);
      expect(result.current.tabState.tabs[0].path).toBe("/work/Mine.md");
    });

    it("never writes over a file there that can't be read", async () => {
      // Locked or not downloaded: no time read, yet the name is taken.
      vi.mocked(fs.fileMtimeMs).mockResolvedValue(null);
      vi.mocked(fs.createTextFile).mockImplementation(async (p) => {
        if (p === "/work/Trip plan.md") throw new Error(ownError("exists"));
      });
      const result = setup(draft, "/work");
      await act(async () => {
        expect(await result.current.autosaveTab("a")).toBe("saved");
      });
      const written = vi.mocked(fs.writeTextFile).mock.calls.map(([p]) => p);
      expect(written).not.toContain("/work/Trip plan.md");
      expect(result.current.tabState.tabs[0].path).toBe("/work/Trip plan 2.md");
    });

    it("takes the next number when two drafts of one name save together", async () => {
      const written: string[] = [];
      onDisk(written);
      vi.mocked(fs.createTextFile).mockImplementation(async (p) => {
        if (written.includes(p)) throw new Error(ownError("exists"));
        written.push(p);
      });
      const result = setup(draft, "/work");
      act(() =>
        result.current.tabState.setTabs([draft, { ...draft, id: "b" }]),
      );
      await act(async () => {
        await Promise.all([
          result.current.autosaveTab("a"),
          result.current.autosaveTab("b"),
        ]);
      });
      expect(written).toEqual(["/work/Trip plan.md", "/work/Trip plan 2.md"]);
    });
  });

  it("keeps a file changed on disk unless the user chooses to overwrite", async () => {
    vi.mocked(fs.fileMtimeMs).mockResolvedValue(5);
    vi.mocked(showChoice).mockResolvedValue(null);
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("conflict");
    });
    expect(showChoice).toHaveBeenCalledTimes(1);
    expect(fs.writeTextFile).not.toHaveBeenCalled();
  });

  it("asks before recreating a file deleted or moved elsewhere", async () => {
    vi.mocked(fs.fileMtimeMs).mockResolvedValue(null);
    vi.mocked(showConfirm).mockResolvedValue(false);
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("conflict");
    });
    expect(vi.mocked(showConfirm).mock.calls[0][1].title).toBe(
      "File Moved or Deleted",
    );
    expect(fs.writeTextFile).not.toHaveBeenCalled();
  });

  it("starts an autosave's conflict prompt on Cancel, a manual save's on Overwrite", async () => {
    vi.mocked(fs.fileMtimeMs).mockResolvedValue(5);
    vi.mocked(showChoice).mockResolvedValue(null);
    const result = setup(doc);
    await act(async () => {
      await result.current.autosaveTab("a");
      await result.current.saveTab("a");
    });
    const focusCancel = vi
      .mocked(showChoice)
      .mock.calls.map(([, options]) => options.focusCancel);
    expect(focusCancel).toEqual([true, false]);
  });

  it("writes where the tab is now when the tree renames its file during the save", async () => {
    const hook: { result?: ReturnType<typeof setup> } = {};
    const moveTo = (path: string) =>
      hook.result!.current.tabState.setTabs((tabs) =>
        tabs.map((tab) => ({ ...tab, path })),
      );
    // The tree renames the file while the save stats it, and again while
    // it asks whether to recreate it: the old names must not come back.
    vi.mocked(fs.fileMtimeMs).mockImplementation(async (p) => {
      if (p === "/notes/a.md") moveTo("/notes/b.md");
      return p === "/notes/c.md" ? 1 : null;
    });
    vi.mocked(showConfirm).mockImplementation(async () => {
      moveTo("/notes/c.md");
      return true;
    });
    const result = (hook.result = setup(doc));
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(true);
    });
    expect(vi.mocked(fs.writeTextFile).mock.calls.map(([p]) => p)).toEqual([
      "/notes/c.md",
    ]);
    expect(result.current.tabState.tabs[0]).toMatchObject({
      path: "/notes/c.md",
      savedContent: doc.content,
    });
  });

  it("is not called saved until written where the tree moved it during the write", async () => {
    const hook: { result?: ReturnType<typeof setup> } = {};
    vi.mocked(fs.fileMtimeMs).mockResolvedValue(1);
    vi.mocked(fs.writeTextFile).mockImplementationOnce(async () => {
      hook.result!.current.tabState.setTabs((tabs) =>
        tabs.map((tab) => ({ ...tab, path: "/notes/b.md" })),
      );
    });
    const result = (hook.result = setup(doc));
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("saved");
    });
    expect(vi.mocked(fs.writeTextFile).mock.calls.map(([p]) => p)).toEqual([
      "/notes/a.md",
      "/notes/b.md",
    ]);
    expect(result.current.tabState.tabs[0].savedContent).toBe(doc.content);
  });

  it("reports a failed write as the save error", async () => {
    vi.mocked(fs.fileMtimeMs).mockResolvedValue(1);
    vi.mocked(fs.writeTextFile).mockRejectedValue("Permission denied");
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("failed");
    });
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(result.current.tabState.tabs[0].savedContent).toBe("original");
  });

  it("does not take its own earlier write for an outside change", async () => {
    // A save right behind another, before React has rendered the first
    // one's new mtime into the tab state.
    vi.mocked(fs.fileMtimeMs)
      .mockResolvedValueOnce(1) // first save: conflict check
      .mockResolvedValue(2); // the file after it
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(true);
      result.current.tabState.updateTab("a", { content: "more" });
      expect(await result.current.autosaveTab("a")).toBe("saved");
    });
    expect(showConfirm).not.toHaveBeenCalled();
  });
});

describe("saveTabAs", () => {
  it("brings a document's images to the file it is saved as", async () => {
    // The new file is there, with a time and its text, once it is written.
    const written = () => vi.mocked(fs.writeTextFile).mock.calls.at(-1)?.[1];
    vi.mocked(fs.fileMtimeMs).mockImplementation(async () =>
      written() === undefined ? null : 3,
    );
    vi.mocked(fs.saveFileDialog).mockResolvedValue("/elsewhere/b.md");
    vi.mocked(fs.readTextFile).mockImplementation(async () => {
      const text = written();
      if (text === undefined) throw new Error("not found");
      return text;
    });
    vi.mocked(fs.migrateDraftImages).mockResolvedValue([
      { old: "pics/p.png", new: "assets/p.png" },
    ]);
    const result = setup({ ...doc, content: "![](pics/p.png)\n" });
    await act(async () => {
      expect(await result.current.saveTabAs("a")).toBe(true);
    });
    expect(fs.migrateDraftImages).toHaveBeenCalledWith(
      "/elsewhere/b.md",
      ["pics/p.png"],
      "assets",
      "/notes/a.md",
    );
    expect(fs.writeTextFile).toHaveBeenLastCalledWith(
      "/elsewhere/b.md",
      "![](assets/p.png)\n",
    );
    expect(result.current.tabState.tabs[0]).toMatchObject({
      path: "/elsewhere/b.md",
      content: "![](assets/p.png)\n",
      reloadKey: 1,
    });
  });
});

describe("saveFolder", () => {
  it("starts Save As by the document, the open folder, then the last save", () => {
    setUiState("lastSaveFolder", "/notes/last");
    expect(saveFolder("/work/a.md", "/open")).toBe("/work");
    expect(saveFolder(null, "/open")).toBe("/open");
    expect(saveFolder(null, null)).toBe("/notes/last");
  });
});

describe("movedPictures", () => {
  it("points a picture typed around during a save where the save moved it", () => {
    const before = "![a](/data/draft-assets/a.png)\n";
    const after = "![a](assets/a.png)\n";
    const live = "Typed on.\n\n![a](/data/draft-assets/a.png)\n";
    expect(movedPictures(before, after, live)).toBe(
      "Typed on.\n\n![a](assets/a.png)\n",
    );
  });
});
