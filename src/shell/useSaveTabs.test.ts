// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveFolder, useSaveTabs } from "./useSaveTabs";
import { movedPictures } from "./useSaveWrites";
import { setUiState } from "../platform/storage/ui-state";
import { useTabState } from "./tabs/useTabState";
import { fs } from "../platform/ipc";
import { ownError } from "../platform/utils/error-text";
import {
  showChoice,
  showConfirm,
  showMessage,
} from "../ui/controls/app-dialog";
import en from "../platform/i18n/locales/en";
import type { DocTab } from "../editor/document/doc-tabs";
import type { Strings } from "../platform/i18n/strings";

vi.mock("../platform/ipc", () => ({
  fs: {
    readDocument: vi.fn(),
    writeDocument: vi.fn(),
    diskState: vi.fn(),
    createTextFile: vi.fn(),
    saveFileDialog: vi.fn(),
    migrateDraftImages: vi.fn(),
    renameEntry: vi.fn(),
  },
  session: { addRecentFile: vi.fn() },
  ownNotes: { read: vi.fn(async () => null), write: vi.fn() },
}));
vi.mock("../ui/controls/app-dialog", () => ({
  showChoice: vi.fn(),
  showConfirm: vi.fn(),
  showMessage: vi.fn(),
}));

/**
 * The backend's disk (src-tauri/crates/files/src/disk) in memory: each file has a
 * version that each write moves on, a write expecting a version is
 * refused when the file is at another or gone, and a file the app moved
 * (`movedByApp`) is followed, as `write_document` does.
 */
const disk = new Map<string, { text: string; at: number }>();
const movedByApp = new Map<string, string>();
const versionOf = (path: string) =>
  disk.has(path) ? `v${disk.get(path)!.at}` : null;
let clock = 10;
/** Another app writes `path`. */
const theyWrite = (path: string, text: string) =>
  disk.set(path, { text, at: ++clock });

const doc: DocTab = {
  id: "a",
  path: "/notes/a.md",
  content: "edited\nline",
  savedContent: "original",
  // Read from a file with Windows line endings.
  disk: { version: "v1", crlf: true, bom: false },
  sourceMode: false,
  reloadKey: 0,
};

/** The paths written, in order. */
const writes = () => vi.mocked(fs.writeDocument).mock.calls.map(([p]) => p);

beforeEach(() => {
  vi.clearAllMocks();
  disk.clear();
  movedByApp.clear();
  disk.set("/notes/a.md", { text: "original\r\n", at: 1 });
  vi.mocked(fs.diskState).mockImplementation(async (path) => {
    const version = versionOf(path);
    return version ? { kind: "present", version } : { kind: "gone" };
  });
  vi.mocked(fs.readDocument).mockImplementation(async (path) => {
    const file = disk.get(path);
    if (!file) throw new Error("not found");
    return { text: file.text, version: versionOf(path)!, encoding: "utf8" };
  });
  vi.mocked(fs.writeDocument).mockImplementation(
    async (asked, text, expected) => {
      let path = asked;
      if (expected !== null) {
        const moved = movedByApp.get(path);
        if (!disk.has(path) && moved && versionOf(moved) === expected)
          path = moved;
        const now = versionOf(path);
        if (now === null) return { kind: "gone" as const };
        if (now !== expected) return { kind: "changed" as const, version: now };
      }
      disk.set(path, { text, at: ++clock });
      return {
        kind: "saved",
        path,
        version: versionOf(path)!,
        encoding: "utf8",
      };
    },
  );
  vi.mocked(fs.createTextFile).mockImplementation(async (path, text) => {
    if (disk.has(path)) throw new Error(ownError("exists"));
    disk.set(path, { text, at: ++clock });
  });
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
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("saved");
    });
    // The file's own line endings, kept on the tab: nothing read to save.
    expect(fs.writeDocument).toHaveBeenCalledWith(
      "/notes/a.md",
      "edited\r\nline",
      "v1",
      "utf8",
    );
    expect(fs.readDocument).not.toHaveBeenCalled();
    expect(result.current.tabState.tabs[0]).toMatchObject({
      savedContent: "edited\nline",
      disk: { version: versionOf("/notes/a.md"), crlf: true },
    });
  });

  describe("an untitled document", () => {
    const draft: DocTab = {
      ...doc,
      path: null,
      content: "# Trip plan\n\nday one",
      savedContent: "",
      disk: null,
    };
    const onDisk = (taken: string[]) => {
      for (const path of taken) theyWrite(path, "theirs");
    };

    it("is saved into the open folder under its heading, without a dialog", async () => {
      onDisk(["/work/Trip plan.md"]);
      const result = setup(draft, "/work");
      await act(async () => {
        expect(await result.current.autosaveTab("a")).toBe("saved");
      });
      expect(fs.saveFileDialog).not.toHaveBeenCalled();
      // The taken name is numbered, never overwritten.
      expect(fs.writeDocument).toHaveBeenCalledWith(
        "/work/Trip plan 2.md",
        draft.content,
        null,
        "utf8",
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
      expect(fs.writeDocument).not.toHaveBeenCalled();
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
      expect(writes()).toEqual(["/work/Spring garden.md"]);
    });

    it("has its file follow the title until it is named by hand", async () => {
      onDisk([]);
      vi.mocked(fs.renameEntry).mockImplementation(async (from, name) => {
        disk.set(`/work/${name}`, disk.get(from)!);
        disk.delete(from);
        return `/work/${name}`;
      });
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
      // Locked or not downloaded: not to be looked at, yet the name is taken.
      vi.mocked(fs.diskState).mockResolvedValue({
        kind: "unavailable",
        error: "locked",
      });
      vi.mocked(fs.createTextFile).mockImplementation(async (p, text) => {
        if (p === "/work/Trip plan.md") throw new Error(ownError("exists"));
        disk.set(p, { text, at: ++clock });
      });
      const result = setup(draft, "/work");
      await act(async () => {
        expect(await result.current.autosaveTab("a")).toBe("saved");
      });
      expect(writes()).not.toContain("/work/Trip plan.md");
      expect(result.current.tabState.tabs[0].path).toBe("/work/Trip plan 2.md");
    });

    it("takes the next number when two drafts of one name save together", async () => {
      const written: string[] = [];
      vi.mocked(fs.createTextFile).mockImplementation(async (p, text) => {
        if (disk.has(p)) throw new Error(ownError("exists"));
        disk.set(p, { text, at: ++clock });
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
    theyWrite("/notes/a.md", "theirs");
    vi.mocked(showChoice).mockResolvedValue(null);
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("conflict");
    });
    expect(showChoice).toHaveBeenCalledTimes(1);
    expect(disk.get("/notes/a.md")?.text).toBe("theirs");
  });

  it("overwrites only the version the user was shown", async () => {
    theyWrite("/notes/a.md", "theirs");
    vi.mocked(showChoice)
      .mockImplementationOnce(async () => {
        // Written again while the question was up: asked again.
        theyWrite("/notes/a.md", "theirs, again");
        return "ok";
      })
      .mockResolvedValueOnce("ok");
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(true);
    });
    expect(showChoice).toHaveBeenCalledTimes(2);
    expect(disk.get("/notes/a.md")?.text).toBe("edited\r\nline");
  });

  it("takes the other app's text when the user says so", async () => {
    theyWrite("/notes/a.md", "theirs\r\n");
    vi.mocked(showChoice).mockResolvedValue("alt");
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(false);
    });
    expect(result.current.tabState.tabs[0]).toMatchObject({
      content: "theirs\n",
      savedContent: "theirs\n",
      disk: { version: versionOf("/notes/a.md") },
    });
    expect(disk.get("/notes/a.md")?.text).toBe("theirs\r\n");
  });

  it("asks before recreating a file deleted or moved elsewhere", async () => {
    disk.delete("/notes/a.md");
    vi.mocked(showConfirm).mockResolvedValue(false);
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("conflict");
    });
    expect(vi.mocked(showConfirm).mock.calls[0][1].title).toBe(
      "File Moved or Deleted",
    );
    expect(disk.has("/notes/a.md")).toBe(false);
  });

  it("starts an autosave's conflict prompt on Cancel, a manual save's on Overwrite", async () => {
    theyWrite("/notes/a.md", "theirs");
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

  it("writes once, where the tree moved the file while the save was on its way", async () => {
    const hook: { result?: ReturnType<typeof setup> } = {};
    // The tree renames the file as the write leaves: the backend follows
    // the app's own move; the tab follows the rename.
    const write = vi.mocked(fs.writeDocument).getMockImplementation()!;
    vi.mocked(fs.writeDocument).mockImplementationOnce(async (...args) => {
      disk.set("/notes/b.md", disk.get("/notes/a.md")!);
      disk.delete("/notes/a.md");
      movedByApp.set("/notes/a.md", "/notes/b.md");
      hook.result!.current.tabState.setTabs((tabs) =>
        tabs.map((tab) => ({ ...tab, path: "/notes/b.md" })),
      );
      return write(...args);
    });
    const result = (hook.result = setup(doc));
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("saved");
    });
    expect(writes()).toEqual(["/notes/a.md"]);
    expect(disk.has("/notes/a.md")).toBe(false);
    expect(disk.get("/notes/b.md")?.text).toBe("edited\r\nline");
    expect(showConfirm).not.toHaveBeenCalled();
    expect(result.current.tabState.tabs[0]).toMatchObject({
      path: "/notes/b.md",
      savedContent: doc.content,
    });
  });

  it("reports a failed write as the save error", async () => {
    vi.mocked(fs.writeDocument).mockRejectedValue("Permission denied");
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("failed");
    });
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(result.current.tabState.tabs[0].savedContent).toBe("original");
  });

  it("offers UTF-8 when a Windows GBK file can't hold the text, and saves it so only if told", async () => {
    // As the backend refuses it: GBK has no byte for the emoji.
    const write = vi.mocked(fs.writeDocument).getMockImplementation()!;
    vi.mocked(fs.writeDocument).mockImplementation(async (...args) =>
      args[3] === "gbk"
        ? Promise.reject(ownError("notInEncoding"))
        : write(...args),
    );
    const gbk: DocTab = {
      ...doc,
      content: "price € 6 😀",
      disk: { version: "v1", crlf: false, bom: false, encoding: "gbk" },
    };
    vi.mocked(showConfirm).mockResolvedValueOnce(false);
    const result = setup(gbk);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(false);
    });
    expect(disk.get("/notes/a.md")?.text).toBe("original\r\n");
    expect(result.current.tabState.tabs[0].disk?.encoding).toBe("gbk");

    vi.mocked(showConfirm).mockResolvedValueOnce(true);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(true);
    });
    expect(vi.mocked(fs.writeDocument).mock.calls.map((c) => c[3])).toEqual([
      "gbk",
      "gbk",
      "utf8",
    ]);
    expect(disk.get("/notes/a.md")?.text).toBe("price € 6 😀");
    expect(result.current.tabState.tabs[0]).toMatchObject({
      savedContent: "price € 6 😀",
      disk: { encoding: "utf8" },
    });
  });

  it("told to keep GBK, autosave asks no more; a save of the user's own asks again", async () => {
    const write = vi.mocked(fs.writeDocument).getMockImplementation()!;
    vi.mocked(fs.writeDocument).mockImplementation(async (...args) =>
      args[3] === "gbk"
        ? Promise.reject(ownError("notInEncoding"))
        : write(...args),
    );
    const gbk: DocTab = {
      ...doc,
      content: "price € 6 😀",
      disk: { version: "v1", crlf: false, bom: false, encoding: "gbk" },
    };
    vi.mocked(showConfirm).mockResolvedValue(false);
    const result = setup(gbk);
    await act(async () => {
      expect(await result.current.autosaveTab("a")).toBe("failed");
      expect(await result.current.autosaveTab("a")).toBe("failed");
    });
    expect(showConfirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(false);
    });
    expect(showConfirm).toHaveBeenCalledTimes(2);
    expect(showMessage).not.toHaveBeenCalled();
    expect(disk.get("/notes/a.md")?.text).toBe("original\r\n");
    expect(result.current.tabState.tabs[0].disk?.encoding).toBe("gbk");
  });

  it("does not take its own earlier write for an outside change", async () => {
    // A save right behind another, before React has rendered the first
    // one's new version into the tab state.
    const result = setup(doc);
    await act(async () => {
      expect(await result.current.saveTab("a")).toBe(true);
      result.current.tabState.updateTab("a", { content: "more" });
      expect(await result.current.autosaveTab("a")).toBe("saved");
    });
    expect(showConfirm).not.toHaveBeenCalled();
    expect(showChoice).not.toHaveBeenCalled();
  });
});

describe("saveTabAs", () => {
  it("brings a document's images to the file it is saved as", async () => {
    vi.mocked(fs.saveFileDialog).mockResolvedValue("/elsewhere/b.md");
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
    // In the document's own line endings.
    expect(disk.get("/elsewhere/b.md")?.text).toBe("![](assets/p.png)\r\n");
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
