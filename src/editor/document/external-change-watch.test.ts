// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useExternalChangeReload } from "../../shell/useExternalChangeReload";
import { useTabState } from "../../shell/tabs/useTabState";
import { fs } from "../../platform/ipc";
import type { DocTab } from "./doc-tabs";
import type { DiskChanged } from "../../platform/bindings/files";

vi.mock("../../platform/ipc", () => ({
  fs: { readDocument: vi.fn(), diskState: vi.fn() },
  ownNotes: { read: async () => null },
}));
vi.mock("../../platform/this-window", () => ({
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
vi.mock("../../platform/disk-changes", () => ({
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

/** A write of the tab's file told, by this window (`mine`: a link
 *  rewrite, an agent's write, as the backend once marked them) or another. */
const changed = (version: string, mine = false) =>
  act(async () => {
    for (const l of hub.listeners)
      l({
        dirs: [],
        files: [{ path: tab.path!, state: { kind: "present", version } }],
        trees: [],
        all: false,
        ...(mine ? { origin: "main" } : {}),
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
    encoding: "utf8",
  });
  const { result, flushes } = setup();
  // Its own save, told back: no news, no editor flushed.
  await changed("v1");
  expect(flushes).not.toHaveBeenCalled();
  expect(fs.readDocument).not.toHaveBeenCalled();
  await changed("v2");
  expect(result.current.tabs[0]).toMatchObject({
    content: "# Longer\n",
    savedContent: "# Longer\n",
    disk: { version: "v2" },
  });
});

it("takes this window's own write that is no save of the tab (a link rewritten after a move)", async () => {
  vi.mocked(fs.readDocument).mockResolvedValue({
    text: "# Long, [moved](b/a.md)\n",
    version: "v3",
    encoding: "utf8",
  });
  const { result } = setup();
  await changed("v3", true);
  expect(result.current.tabs[0]).toMatchObject({
    savedContent: "# Long, [moved](b/a.md)\n",
    disk: { version: "v3" },
  });
});

it("hears a save's echo before the tab took its version as no news: the tab is dirty until then", async () => {
  const { result } = setup();
  act(() => result.current.updateTab(tab.id, { content: "# Saving\n" }));
  await changed("v9");
  expect(fs.readDocument).not.toHaveBeenCalled();
  act(() =>
    result.current.updateTab(tab.id, {
      savedContent: "# Saving\n",
      disk: { version: "v9", crlf: false, bom: false },
    }),
  );
  await changed("v9");
  expect(fs.readDocument).not.toHaveBeenCalled();
  expect(result.current.tabs[0].content).toBe("# Saving\n");
});

it("leaves a dirty tab to the save-time question", async () => {
  const { result } = setup();
  act(() => result.current.updateTab(tab.id, { content: "# Mine\n" }));
  await changed("v2");
  expect(fs.readDocument).not.toHaveBeenCalled();
  expect(result.current.tabs[0].content).toBe("# Mine\n");
});
