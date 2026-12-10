// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTabDragMerge } from "./useTabDragMerge";
import { windowIpc } from "../../platform/ipc";
import { makeBlankTab, type DocTab } from "../../editor/document/doc-tabs";
import en from "../../platform/i18n/locales/en";
import type { Strings } from "../../platform/i18n/strings";

// A desktop window whose events the test sends by hand.
const handlers = new Map<string, (event: { payload: unknown }) => void>();
const moved: Array<() => void> = [];
vi.mock("../../platform/capabilities", async (real) => ({
  ...(await real<object>()),
  canDragTabsBetweenWindows: true,
}));
vi.mock("../../platform/events", () => ({
  listenToThisWindow: (name: string, h: (e: { payload: unknown }) => void) => {
    handlers.set(name, h);
    return Promise.resolve(() => handlers.delete(name));
  },
  unlistenAll:
    (...all: Promise<() => void>[]) =>
    () =>
      all.forEach((p) => void p.then((u) => u())),
}));
vi.mock("../../platform/this-window", () => ({
  thisWindow: () => ({
    label: "B",
    onMoved: (h: () => void) => {
      moved.push(h);
      return Promise.resolve(() => {});
    },
    outerPosition: () => Promise.resolve({ x: 0, y: 0 }),
    scaleFactor: () => Promise.resolve(1),
  }),
}));
vi.mock("../../platform/ipc", () => ({
  drafts: { clearDraftSnapshot: vi.fn(() => Promise.resolve()) },
  windowIpc: {
    // A new window opens over the first one, as File › New Window does.
    listWindowBounds: vi.fn(() =>
      Promise.resolve([
        { label: "A", x: 0, y: 0, width: 1440, height: 900, scaleFactor: 1 },
      ]),
    ),
    startWindowDragTracking: vi.fn(() => Promise.resolve(true)),
    startFloatingTabDrag: vi.fn(() => Promise.resolve()),
    moveTabToNewWindow: vi.fn(() => Promise.resolve()),
  },
}));

afterEach(cleanup);

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("useTabDragMerge", () => {
  // #828: a window of one tab, moved by its bar over another window's,
  // vanished into that window as a tab.
  it("moves a single-tab window without handing its tab to the window under it", async () => {
    const tab: DocTab = { ...makeBlankTab(), id: "only" };
    renderHook(() =>
      useTabDragMerge({
        liveTabs: () => [tab],
        t: en as Strings,
        removeTab: vi.fn(),
        setTabs: vi.fn(),
        setActiveTabId: vi.fn(),
      }),
    );
    await flush();
    // The window is dragged by its bar: it moves, the button held down,
    // the pointer over the other window's tab row.
    moved.forEach((h) => h());
    await flush();
    for (const x of [300, 320, 340]) {
      handlers.get("window-drag-tick")?.({
        payload: { x, y: 20, down: true },
      });
      await flush();
    }
    expect(windowIpc.startFloatingTabDrag).not.toHaveBeenCalled();
  });
});
