import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileDropTarget } from "../../engine/controls/document-drop";

const doc = vi.hoisted(() => ({
  target: null as FileDropTarget | null,
  filled: [] as string[][],
}));
const plugin = vi.hoisted(() => ({ claims: new Set<string>() }));
/** The slot the row's places give: the window may change them mid-drag. */
const rowSlot = vi.hoisted(() => ({ index: 1 }));
/** The zone under the pointer, by x: off the documents left of 0, on the
 *  left edge up to 20, the body after. */
const zoneAt = (x: number) =>
  x < 0 ? null : x < 20 ? "left" : ("center" as const);

vi.mock("../../engine/layout/drop-zones", () => ({
  dropGeometry: () => ({
    bars: [],
    panes: [
      { tabId: "t1", rect: { left: 0, right: 500, top: 0, bottom: 500 } },
    ],
  }),
  // Above the documents (y < 0): island p1's tab row, past its first tab.
  barDropAt: (_x: number, y: number) =>
    y < 0 ? { pane: "p1", index: rowSlot.index, rect: {} } : null,
  dropTargetAt: (x: number) => {
    const zone = zoneAt(x);
    return zone && { zone, tabId: "t1", rect: {} };
  },
}));
vi.mock("../../engine/layout/store", () => ({
  paneOf: () => "p1",
  shownIsland: () => ({ front: "t1" }),
  windowLayout: () => ({
    root: { kind: "pane", id: "p1", tabs: ["t1", "t2", "t3"], front: "t1" },
  }),
}));
const split = vi.hoisted(() => ({
  shown: [] as string[],
  incoming: [] as unknown[],
  seated: [] as unknown[][],
  faded: [] as unknown[],
}));
vi.mock("../../engine/controls/tabs/incoming-tab", () => ({
  setIncomingTab: (tab: unknown) => split.incoming.push(tab),
}));
vi.mock("../islands/split-drop", () => ({
  arrivalPreview: () => ({
    clear() {},
    // Only a split: a body with no tab row shows "center".
    show: (_x: number, _y: number, target: { zone: string }) =>
      target.zone !== "center" && split.shown.push(target.zone),
    take: () => null,
    seat: (...args: unknown[]) => split.seated.push(args),
    previewing: () => false,
    fade: (ids: unknown) => split.faded.push(ids),
  }),
}));
vi.mock("../../platform/ipc", () => ({
  fs: { pictureSize: () => Promise.resolve(null) },
}));
vi.mock("../../plugins/contributions/drop-handlers", () => ({
  dropClaimed: (name: string) => plugin.claims.has(name),
  // The plugin that claimed it gives nothing for it.
  provideDrop: () => Promise.resolve(null),
}));
vi.mock("../../engine/controls/document-drop", () => ({
  fileRooms: () => ({
    targetIn: () => doc.target,
    show: () => true,
    clear() {},
    async fill(produce: (target: FileDropTarget) => Promise<string[]>) {
      doc.filled.push(await produce(doc.target!));
      return true;
    },
  }),
}));

import { fileDropOnDocuments } from "./file-drop-session";
import { ENTRY_EDGE_DWELL } from "../../engine/drag/drop-intent";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function session(
  open: (path: string, first: boolean) => Promise<void>,
  tabOf: (path: string) => string | null = () => null,
) {
  return fileDropOnDocuments({
    open: (path, _target, first) => open(path, first),
    openFolder: () => {},
    tabOf,
    linkRoot: () => null,
    hints: () => ({ image: "", link: "" }),
    failed: () => {},
  });
}

describe("files let go on a document", () => {
  beforeEach(() => {
    doc.target = null;
    doc.filled = [];
    plugin.claims.clear();
  });

  it("open one after another, in the order dropped, only the first as first", async () => {
    const opened: [string, boolean][] = [];
    let finishFirst = () => {};
    const drop = session((path, first) => {
      opened.push([path, first]);
      return path.endsWith("a.md")
        ? new Promise<void>((resolve) => (finishFirst = resolve))
        : Promise.resolve();
    });
    const files = ["/d/a.md", "/d/b.md"].map((path) => ({
      path,
      isDir: false,
      fromSystem: true,
    }));
    expect(drop.drop(files, 100, 10, false)).toBe(true);
    await flush();
    // The second waits for the first, however long it takes to read.
    expect(opened).toEqual([["/d/a.md", true]]);
    finishFirst();
    await flush();
    expect(opened).toEqual([
      ["/d/a.md", true],
      ["/d/b.md", false],
    ]);
  });

  it("a plugin's file it then declines, in a draft, opens instead of being lost", async () => {
    doc.target = {
      docPath: null,
      imageFolder: "assets",
      storeImage: () => Promise.resolve(null),
    };
    plugin.claims.add("data.csv");
    const opened: string[] = [];
    const drop = session((path) => {
      opened.push(path);
      return Promise.resolve();
    });
    drop.drop([{ path: "/d/data.csv", isDir: false }], 100, 10, false);
    await vi.waitFor(() => expect(doc.filled).toEqual([[]]));
    await flush();
    expect(opened).toEqual(["/d/data.csv"]);
  });
});

describe("a note dragged onto the documents", () => {
  const note = [{ path: "/d/a.md", isDir: false }];
  beforeEach(() => {
    split.shown = [];
    split.incoming = [];
    split.seated = [];
    split.faded = [];
    doc.target = null;
    rowSlot.index = 1;
  });

  it("over a tab row, a new tab's room stands at its slot there", () => {
    const drop = session(() => Promise.resolve());
    drop.over(note, 100, -10, false);
    expect(split.incoming.at(-1)).toEqual({
      pane: "p1",
      index: 1,
      titles: ["a.md"],
    });
    expect(split.seated).toEqual([]);
    drop.leave();
    expect(split.incoming.at(-1)).toBe(null);
  });

  it("several, a room for each in the order dragged; one already open faded where it is", () => {
    const three = ["/d/a.md", "/d/b.md", "/d/c.md"].map((path) => ({
      path,
      isDir: false,
    }));
    const drop = session(
      () => Promise.resolve(),
      (path) => (path === "/d/b.md" ? "t2" : null),
    );
    drop.over(three, 100, -10, false);
    expect(split.incoming.at(-1)).toEqual({
      pane: "p1",
      index: 1,
      titles: ["a.md", "b.md", "c.md"],
    });
    expect(split.seated).toEqual([]);
    expect(split.faded.at(-1)).toEqual(["t2"]);
    drop.leave();
  });

  it("several let go on a row: the last first, each right after the tab before the slot, an open one among them leaving its place", async () => {
    const opened: [string, unknown][] = [];
    const drop = fileDropOnDocuments({
      open: (path, target) => {
        opened.push([path, (target as { after?: unknown }).after]);
        return Promise.resolve();
      },
      openFolder: () => {},
      // t1 (before the slot) is b.md's: it moves, so the anchor is none.
      tabOf: (path) => (path === "/d/b.md" ? "t1" : null),
      linkRoot: () => null,
      hints: () => ({ image: "", link: "" }),
      failed: () => {},
    });
    const files = ["/d/a.md", "/d/b.md", "/d/c.md"].map((path) => ({
      path,
      isDir: false,
    }));
    drop.drop(files, 100, -10, false);
    await vi.waitFor(() => expect(opened).toHaveLength(3));
    expect(opened).toEqual([
      ["/d/c.md", null],
      ["/d/b.md", null],
      ["/d/a.md", null],
    ]);
  });

  it("let go after the window changed under a still pointer (the sidebar shut, still sliding): it opens at the slot shown, not one read anew", async () => {
    const after: unknown[] = [];
    const drop = fileDropOnDocuments({
      open: (_path, target) => {
        after.push((target as { after?: unknown }).after);
        return Promise.resolve();
      },
      openFolder: () => {},
      tabOf: () => null,
      linkRoot: () => null,
      hints: () => ({ image: "", link: "" }),
      failed: () => {},
    });
    rowSlot.index = 2;
    drop.over(note, 100, -10, false);
    expect(split.incoming.at(-1)).toMatchObject({ index: 2 });
    // The same point now lies past the row's last tab.
    rowSlot.index = 3;
    drop.drop(note, 100, -10, false);
    await vi.waitFor(() => expect(after).toEqual(["t2"]));
  });

  it("already open, its own tab is shown at the slot, never a second one", () => {
    const drop = session(
      () => Promise.resolve(),
      (path) => (path === "/d/a.md" ? "t2" : null),
    );
    drop.over(note, 100, -10, false);
    expect(split.incoming.filter(Boolean)).toEqual([]);
    expect(split.seated).toEqual([["t2", "p1", 1]]);
    drop.leave();
  });

  it("passes over the edge it comes in by without the islands making room", () => {
    const drop = session(() => Promise.resolve());
    drop.over(note, -5, 10, false);
    drop.over(note, 10, 10, false);
    drop.over(note, 100, 10, false);
    expect(split.shown).toEqual([]);
    // Back on the edge from the body, it splits.
    drop.over(note, 10, 10, false);
    expect(split.shown).toEqual(["left"]);
    drop.leave();
  });

  it("rested on the edge it came in by, the islands make room there; come in again from outside, it waits again", () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
    try {
      const drop = session(() => Promise.resolve());
      drop.over(note, -5, 10, false);
      drop.over(note, 10, 10, false);
      vi.advanceTimersByTime(ENTRY_EDGE_DWELL - 50);
      expect(split.shown).toEqual([]);
      // A hand not quite still still rests.
      drop.over(note, 12, 12, false);
      vi.advanceTimersByTime(60);
      expect(split.shown).toEqual(["left"]);
      // Out to the sidebar and back: the edge waits its dwell again.
      drop.over(note, -5, 10, false);
      drop.over(note, 10, 10, false);
      vi.advanceTimersByTime(ENTRY_EDGE_DWELL - 50);
      expect(split.shown).toEqual(["left"]);
      vi.advanceTimersByTime(60);
      expect(split.shown).toEqual(["left", "left"]);
      drop.leave();
      // Gone with the drag: nothing waits to be shown.
      drop.over(note, -5, 10, false);
      drop.over(note, 10, 10, false);
      drop.leave();
      vi.advanceTimersByTime(ENTRY_EDGE_DWELL * 2);
      expect(split.shown).toEqual(["left", "left"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
