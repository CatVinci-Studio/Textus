// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

const walks = vi.hoisted(() => ({ count: 0 }));
vi.mock("../platform/ipc", () => ({
  fs: {
    indexFolder: async () => ({
      files: [],
      truncated: false,
      n: walks.count++,
    }),
  },
}));

const { folderIndex } = await import("./folder-index");
const { farChanged } = await import("../platform/disk-changes");

const told = (change: { dirs?: string[]; trees?: string[]; all?: boolean }) =>
  farChanged({
    dirs: [],
    files: [],
    trees: [],
    all: false,
    origin: null,
    ...change,
  });

it("is walked once, however long, until a file under the folder comes or goes", async () => {
  vi.useFakeTimers();
  const first = folderIndex("/notes");
  vi.advanceTimersByTime(60_000);
  expect(folderIndex("/notes")).toBe(first);
  // Elsewhere: still the same.
  told({ trees: ["/other"], dirs: ["/notesbook"] });
  expect(folderIndex("/notes")).toBe(first);
  told({ trees: ["/notes"] });
  const second = folderIndex("/notes");
  expect(second).not.toBe(first);
  told({ dirs: ["/notes/deep/er"] });
  expect(folderIndex("/notes")).not.toBe(second);
  vi.useRealTimers();
});
