// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { installTestLocalStorage } from "../../shell/dev/test-local-storage";
import { registerTabEditor, reportTabCaret } from "../tab-editor";
import { makeBlankTab, type DocTab } from "./doc-tabs";
import { flushPendingWrites } from "../../platform/storage/pending-writes";
import {
  activateTab,
  resetWindowModelForTests,
  setWindowTabs,
} from "../../ui/layout/store";
import {
  lastCaret,
  lastScroll,
  mergeCarets,
  placesSaved,
  rememberCaret,
  rememberScroll,
  resetLastPlacesForTests,
  useLastPlaces,
} from "./last-places";

const KEY = "textus-last-carets";
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? "null");

beforeAll(installTestLocalStorage);
beforeEach(() => {
  localStorage.clear();
  resetLastPlacesForTests();
});
afterEach(() => vi.useRealTimers());

describe("mergeCarets", () => {
  it("puts the newest last and drops the oldest past the limit", () => {
    const merged = mergeCarets(
      {
        "/a.md": { offset: 1, version: "v1" },
        "/b.md": { offset: 2, version: "v1" },
      },
      new Map([
        ["/a.md", { offset: 5, version: "v2" }],
        ["/c.md", { pos: 9, version: "v3" }],
      ]),
      2,
    );
    expect(Object.keys(merged)).toEqual(["/a.md", "/c.md"]);
    expect(merged["/a.md"]).toEqual({ offset: 5, version: "v2" });
  });

  it("keeps only valid entries of what was stored", () => {
    expect(
      mergeCarets(
        {
          "/ok.md": { offset: 0, version: "v1" },
          "/no-version.md": { offset: 3 },
          "/negative.md": { offset: -1, version: "v1" },
          "/before-versions.md": { offset: 2, mtime: 1 },
          "/text.md": "12",
        },
        new Map(),
      ),
    ).toEqual({ "/ok.md": { offset: 0, version: "v1" } });
    expect(mergeCarets("garbage", new Map())).toEqual({});
  });
});

describe("the last caret of a document", () => {
  it("comes back while the file is unchanged, not once it changed", () => {
    rememberCaret("/a.md", { offset: 42 }, "v100");
    expect(lastCaret("/a.md", "v100")).toEqual({ offset: 42 });
    expect(lastCaret("/a.md", "v101")).toBeNull();
    expect(lastCaret("/a.md", null)).toBeNull();
    expect(lastCaret("/b.md", "v100")).toBeNull();
  });

  it("is written once a burst of carets rests", () => {
    vi.useFakeTimers();
    rememberCaret("/a.md", { offset: 1 }, "v1");
    rememberCaret("/b.md", { pos: 2 }, "v1");
    rememberCaret("/a.md", { offset: 3 }, "v1");
    expect(stored()).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(stored()).toEqual({
      "/b.md": { pos: 2, model: 2, version: "v1" },
      "/a.md": { offset: 3, version: "v1" },
    });
  });

  it("adds to what is stored rather than replacing it", () => {
    vi.useFakeTimers();
    localStorage.setItem(
      KEY,
      JSON.stringify({ "/other-window.md": { offset: 7, version: "v1" } }),
    );
    rememberCaret("/a.md", { offset: 1 }, "v1");
    vi.advanceTimersByTime(1000);
    expect(Object.keys(stored())).toEqual(["/other-window.md", "/a.md"]);
    expect(lastCaret("/other-window.md", "v1")).toEqual({ offset: 7 });
  });

  it("says a position is from before 1.5.0 when its entry doesn't say how it counts", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ "/old.md": { pos: 9, version: "v1" } }),
    );
    expect(lastCaret("/old.md", "v1")).toEqual({ pos: 9, legacy: true });
    rememberCaret("/new.md", { pos: 9 }, "v1");
    expect(lastCaret("/new.md", "v1")).toEqual({ pos: 9 });
  });
});

describe("useLastPlaces", () => {
  const tab = (id: string, path: string | null): DocTab => ({
    ...makeBlankTab(),
    id,
    path,
    disk: { version: "v5", crlf: false, bom: false },
  });
  afterEach(() => {
    cleanup();
    resetWindowModelForTests();
  });

  it("remembers the caret a tab's editor reports as it leaves", () => {
    renderHook(() => useLastPlaces([tab("t", "/a.md")], true));
    reportTabCaret("t", { offset: 4 });
    expect(lastCaret("/a.md", "v5")).toEqual({ offset: 4 });
  });

  it("writes the active tab's caret at once when the window closes", async () => {
    setWindowTabs(() => [tab("t", "/a.md")]);
    activateTab("t");
    renderHook(() => useLastPlaces([tab("t", "/a.md")], true));
    const stop = registerTabEditor("t", "caret", () => ({ offset: 12 }));
    await flushPendingWrites();
    expect(stored()).toEqual({ "/a.md": { offset: 12, version: "v5" } });
    stop();
  });

  it("asks again, at closing, of each tab that has been on screen", async () => {
    // a.md was left at 4, then saved (its time 5 -> 6) while b.md showed.
    let tabs = [tab("a", "/a.md"), tab("b", "/b.md"), tab("c", "/c.md")];
    setWindowTabs(() => tabs);
    activateTab("b");
    const { rerender } = renderHook(() => useLastPlaces(tabs, true));
    reportTabCaret("a", { offset: 4 });
    tabs = [
      { ...tabs[0], disk: { version: "v6", crlf: false, bom: false } },
      tabs[1],
      tabs[2],
    ];
    rerender();
    const stops = ["a", "b", "c"].map((id) =>
      registerTabEditor(id, "caret", () => ({ offset: 9 })),
    );
    await flushPendingWrites();
    expect(stored()).toEqual({
      "/a.md": { offset: 9, version: "v6" },
      "/b.md": { offset: 9, version: "v5" },
    });
    stops.forEach((stop) => stop());
  });

  it("remembers nothing for a document without a file", () => {
    renderHook(() => useLastPlaces([tab("t", null)], true));
    reportTabCaret("t", { offset: 4 });
    expect(stored()).toBeNull();
  });

  it("remembers nothing with Restore Previous Session off", async () => {
    renderHook(() => useLastPlaces([tab("t", "/a.md")], false));
    reportTabCaret("t", { offset: 4 });
    await flushPendingWrites();
    expect(lastCaret("/a.md", "v5")).toBeNull();
    expect(stored()).toBeNull();
  });

  it("keeps the reading place with the caret, for the file as it was", () => {
    renderHook(() => useLastPlaces([tab("t", "/a.md")], true));
    rememberCaret("/a.md", { offset: 4 }, "v5");
    rememberScroll("/a.md", { block: 3, into: 12 }, "v5");
    expect(lastCaret("/a.md", "v5")).toEqual({ offset: 4 });
    expect(lastScroll("/a.md", "v5")).toEqual({ block: 3, into: 12 });
    // Changed since: neither comes back.
    expect(lastScroll("/a.md", "v6")).toBeNull();
    // Saved by this window, they hold for the file as written, and a caret
    // reported after the save keeps the reading place.
    placesSaved("/a.md", "v5", "v6");
    expect(lastScroll("/a.md", "v6")).toEqual({ block: 3, into: 12 });
    rememberCaret("/a.md", { offset: 9 }, "v6");
    expect(lastCaret("/a.md", "v6")).toEqual({ offset: 9 });
    expect(lastScroll("/a.md", "v6")).toEqual({ block: 3, into: 12 });
    // Written elsewhere meanwhile (not at the time they were kept for).
    placesSaved("/a.md", "v7", "v8");
    expect(lastScroll("/a.md", "v8")).toBeNull();
  });

  it("keeps no reading place with Restore Previous Session off", () => {
    renderHook(() => useLastPlaces([tab("t", "/a.md")], false));
    rememberScroll("/a.md", { block: 3, into: 12 }, "v5");
    expect(lastScroll("/a.md", "v5")).toBeNull();
  });
});
