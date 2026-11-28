// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const watch = vi.hoisted(() => ({ ok: true }));
vi.mock("../platform/ipc", () => ({
  fs: { watchFolders: () => Promise.resolve(watch.ok) },
}));
vi.mock("../platform/events", () => ({
  listenToThisWindow: () => Promise.resolve(() => {}),
  unlistenAll: () => () => {},
}));

const { OpenFolders, useDiskWatch } = await import("./useDiskWatch");
const { treeListings } = await import("./tree-listings");

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** How many times every open folder was read again over `ms`. */
async function rereadsOver(ms: number) {
  const open = new OpenFolders();
  open.add("/share/notes");
  const { result } = renderHook(() => useDiskWatch(open, () => {}));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  return result.current;
}

it("open folders on a network drive, which nothing watches, are read again every ten seconds in front", async () => {
  watch.ok = false;
  const recheck = vi.spyOn(treeListings, "recheck");
  expect(await rereadsOver(30_000)).toBe(3);
  // The ignore files above are looked at again on focus, not on the round.
  expect(recheck).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("focus"));
  expect(recheck).toHaveBeenCalledTimes(1);
});

it("watched folders are never read again on a timer", async () => {
  watch.ok = true;
  expect(await rereadsOver(30_000)).toBe(0);
});
