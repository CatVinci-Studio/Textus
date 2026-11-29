// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useExternalChangeReload } from "./useExternalChangeReload";
import { WATCH_MS } from "./outside-check";
import { useTabState } from "../app/tabs/useTabState";
import { fs } from "../platform/ipc";
import type { DocTab } from "./doc-tabs";

vi.mock("../platform/ipc", () => ({
  fs: {
    fileMtimeMs: vi.fn(),
    readTextFile: vi.fn(),
    onNetworkDrive: vi.fn(async () => false),
  },
}));
vi.mock("../platform/this-window", () => ({
  thisWindow: () => ({ onFocusChanged: () => Promise.resolve(() => {}) }),
}));

const tab: DocTab = {
  id: "long",
  path: "/notes/long.md",
  content: "# Long\n",
  savedContent: "# Long\n",
  diskMtime: 1,
  sourceMode: false,
  reloadKey: 0,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("the routine check reads only file times while typing: no editor is flushed until a file changed", async () => {
  vi.mocked(fs.fileMtimeMs).mockResolvedValue(1);
  vi.mocked(fs.readTextFile).mockResolvedValue("# Long\n");
  // Pulling each editor's unreported edit means writing its whole document.
  const flushes = vi.fn();
  renderHook(() => {
    const state = useTabState();
    const liveTabs = () => {
      flushes();
      return state.liveTabs();
    };
    useExternalChangeReload(liveTabs, state.tabsRef, state.updateTab);
    return state;
  });
  const { result } = renderHook(() => useTabState());
  act(() => {
    result.current.setTabs([tab]);
    result.current.setActiveTabId(tab.id);
  });
  for (let i = 0; i < 5; i++)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WATCH_MS);
    });
  expect(vi.mocked(fs.fileMtimeMs)).toHaveBeenCalled();
  expect(flushes).not.toHaveBeenCalled();
  // Written by another app: now the live text decides.
  vi.mocked(fs.fileMtimeMs).mockResolvedValue(2);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(WATCH_MS);
  });
  expect(flushes).toHaveBeenCalled();
});
