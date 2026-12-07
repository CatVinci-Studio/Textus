import { beforeEach, expect, it, vi } from "vitest";

const tabs = vi.hoisted(() => ({ open: [] as { id: string }[] }));
vi.mock("../ui/layout/store", () => ({ windowTabs: () => tabs.open }));

import { flushPendingWrites } from "../platform/storage/pending-writes";
import { closeTabScope } from "../platform/utils/tab-scope";
import { setMemoryState } from "../platform/utils/memory-policy";
import {
  leaveReading,
  leaveTab,
  leftAtAll,
  onLetGo,
  readingLeft,
  type TabLeft,
} from "./tab-left";

const written: string[] = [];
onLetGo((state) => {
  if (state.unwritten) written.push(state.unwritten);
});

const leftWith = (unwritten: string | null, bytes = 0): TabLeft => ({
  bytes,
  path: "/a.md",
  markdown: "a",
  singleTilde: "subscript",
  doc: {},
  selection: {},
  history: {
    done: { items: [], eventCount: 1 },
    undone: { items: [], eventCount: 0 },
    prevRanges: null,
  },
  unwritten,
});

// A closed tab's id is never used again: each test's tabs are new.
let run = 0;
let t = "";
const fresh = (name: string) => `${name}${run}`;
beforeEach(() => {
  run++;
  t = fresh("t");
  tabs.open = [{ id: t }];
  written.length = 0;
});

it("writes a history as its tab lets go of it, not as the tab leaves the front", () => {
  leaveTab(t, leftWith("h1"));
  expect(written).toEqual([]);
  closeTabScope(t);
  expect(written).toEqual(["h1"]);
  // Written once.
  closeTabScope(t);
  expect(written).toEqual(["h1"]);
});

it("writes at once what an editor leaves as its tab closes", () => {
  tabs.open = [];
  leaveTab(t, leftWith("h2"));
  expect(written).toEqual(["h2"]);
});

it("writes what the window's tabs hold as the window goes, once", async () => {
  leaveTab(t, leftWith("h3"));
  await flushPendingWrites(0);
  await flushPendingWrites(0);
  expect(written).toEqual(["h3"]);
  closeTabScope(t);
  expect(written).toEqual(["h3"]);
});

it("keeps the tabs unseen longest to their text and place past the window's budget", () => {
  const [a, b, c] = ["a", "b", "c"].map(fresh);
  tabs.open = [a, b, c].map((id) => ({ id }));
  // A machine short of memory: 16 MB for the window's kept tabs.
  setMemoryState({ totalMb: 16_384, pressure: 2 });
  const MB = 1024 * 1024;
  leaveReading(a, { block: 3, into: 10 });
  leaveTab(a, leftWith("ha", 7 * MB));
  leaveTab(b, leftWith("hb", 7 * MB));
  expect(written).toEqual([]);
  leaveTab(c, leftWith("hc", 7 * MB));
  // "a" let go: its history written, its place still kept.
  expect(written).toEqual(["ha"]);
  expect(leftAtAll(a, "/a.md", "subscript")).toBeNull();
  expect(readingLeft(a)?.into).toBe(10);
  expect(leftAtAll(c, "/a.md", "subscript")).not.toBeNull();
  // Left again, "b" is the newest: "c" goes next.
  leaveTab(b, leftWith(null, 7 * MB));
  leaveTab(a, leftWith(null, 7 * MB));
  expect(leftAtAll(c, "/a.md", "subscript")).toBeNull();
  expect(leftAtAll(b, "/a.md", "subscript")).not.toBeNull();
  setMemoryState({ totalMb: 16_384, pressure: 0 });
});
