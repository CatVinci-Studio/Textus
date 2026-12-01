// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useExternalChangeReload } from "./useExternalChangeReload";
import { useTabState } from "../app/tabs/useTabState";
import { fs } from "../platform/ipc";
import type { DocTab } from "./doc-tabs";
import type { DiskChanged } from "../platform/bindings/files";

vi.mock("../platform/ipc", () => ({
  fs: { readDocument: vi.fn(), diskState: vi.fn() },
  ownNotes: { read: async () => null },
}));
vi.mock("../platform/this-window", () => ({
  thisWindow: () => ({
    label: "main",
    onFocusChanged: () => Promise.resolve(() => {}),
  }),
}));
/** The backend's disk hub, as the window sees it. */
const hub = vi.hoisted(() => ({
  listeners: new Set<(c: DiskChanged) => void>(),
  followed: [] as string[][],
}));
vi.mock("../platform/disk-changes", () => ({
  follow: () => ({
    set: ({ files }: { files: string[] }) => hub.followed.push(files),
    stop: () => {},
  }),
  onDiskChanged: (l: (c: DiskChanged) => void) => {
    hub.listeners.add(l);
    return () => hub.listeners.delete(l);
  },
  lookAgain: () => {},
}));

const tab: DocTab = {
  id: "long",
  path: "/notes/long.md",
  content: "# Long\n",
  savedContent: "# Long\n",
  disk: { version: "v1", crlf: false, bom: false },
  sourceMode: false,
  reloadKey: 0,
};

const changed = (version: string, origin: string | null = null) =>
  act(async () => {
    for (const l of hub.listeners)
      l({
        dirs: [],
        files: [{ path: tab.path!, state: { kind: "present", version } }],
        trees: [],
        all: false,
        origin,
      });
    await new Promise((r) => setTimeout(r, 0));
  });

afterEach(() => {
  cleanup();
  hub.listeners.clear();
  hub.followed.length = 0;
  vi.clearAllMocks();
});

function setup() {
  // Pulling each editor's unreported edit means writing its whole document.
  const flushes = vi.fn();
  const { result } = renderHook(() => {
    const state = useTabState();
    const liveTabs = () => {
      flushes();
      return state.liveTabs();
    };
    useExternalChangeReload(liveTabs, state.tabsRef, state.updateTab);
    return state;
  });
  act(() => {
    result.current.setTabs([tab]);
    result.current.setActiveTabId(tab.id);
  });
  return { result, flushes };
}

it("keeps no timer: the backend follows the tabs' files and says what changed", () => {
  vi.useFakeTimers({ toFake: ["setInterval", "setTimeout"] });
  const { flushes } = setup();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
  expect(hub.followed.at(-1)).toEqual(["/notes/long.md"]);
  expect(fs.diskState).not.toHaveBeenCalled();
  expect(flushes).not.toHaveBeenCalled();
});

it("takes another app's text into a clean tab, and nothing for its own version", async () => {
  vi.mocked(fs.readDocument).mockResolvedValue({
    text: "# Longer\n",
    version: "v2",
  });
  const { result, flushes } = setup();
  // Its own save, told back: no news, no editor flushed.
  await changed("v1");
  // This window's save, told before its tab took the version.
  await changed("v9", "main");
  expect(flushes).not.toHaveBeenCalled();
  expect(fs.readDocument).not.toHaveBeenCalled();
  await changed("v2");
  expect(result.current.tabs[0]).toMatchObject({
    content: "# Longer\n",
    savedContent: "# Longer\n",
    disk: { version: "v2" },
  });
});

it("leaves a dirty tab to the save-time question", async () => {
  const { result } = setup();
  act(() => result.current.updateTab(tab.id, { content: "# Mine\n" }));
  await changed("v2");
  expect(fs.readDocument).not.toHaveBeenCalled();
  expect(result.current.tabs[0].content).toBe("# Mine\n");
});
