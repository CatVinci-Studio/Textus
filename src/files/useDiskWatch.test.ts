// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DiskChanged } from "../platform/bindings/files";

/** The backend's disk hub, as the window sees it. */
const hub = vi.hoisted(() => ({
  listeners: new Set<(c: DiskChanged) => void>(),
  followed: [] as string[][],
  looks: 0,
}));
vi.mock("../platform/disk-changes", () => ({
  follow: () => ({
    set: ({ dirs }: { dirs: string[] }) => hub.followed.push(dirs),
    stop: () => {},
  }),
  onDiskChanged: (l: (c: DiskChanged) => void) => {
    hub.listeners.add(l);
    return () => hub.listeners.delete(l);
  },
  lookAgain: () => void hub.looks++,
}));

const { OpenFolders, useDiskWatch, foldersShowing } =
  await import("./useDiskWatch");

const tell = (change: Partial<DiskChanged>) =>
  act(() => {
    for (const l of hub.listeners)
      l({
        dirs: [],
        files: [],
        trees: [],
        all: false,
        origin: null,
        ...change,
      });
  });

afterEach(() => {
  vi.useRealTimers();
  hub.listeners.clear();
  hub.followed.length = 0;
  hub.looks = 0;
});

it("follows the open folders, keeps no timer, and reads again only what changed", () => {
  vi.useFakeTimers();
  const open = new OpenFolders();
  open.add("/share/notes");
  const refresh = vi.fn();
  const { result } = renderHook(() => useDiskWatch(open, refresh));
  expect(vi.getTimerCount()).toBe(0);
  tell({ dirs: ["/share/notes", "/elsewhere"] });
  expect(refresh).toHaveBeenCalledWith("/share/notes");
  expect(result.current).toBe(0);
  // The system lost track: every open folder read again.
  tell({ all: true });
  expect(result.current).toBe(1);
  // Back in front: the backend looks again; no folder is read for it.
  window.dispatchEvent(new Event("focus"));
  expect(hub.looks).toBe(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("tells the backend each change of the open folders, in one call a tick", async () => {
  const open = new OpenFolders();
  renderHook(() => useDiskWatch(open, () => {}));
  act(() => {
    open.add("/a");
    open.add("/a/b");
  });
  expect(hub.followed.at(-1)).toEqual(["/a", "/a/b"]);
});

it("shows a folder made deep down in the nearest open folder above it", () => {
  expect(
    foldersShowing(["/n", "/n/a", "C:\\w"], ["/n/a/new/deeper", "c:/w/x"]),
  ).toEqual(["/n/a", "C:\\w"]);
});
