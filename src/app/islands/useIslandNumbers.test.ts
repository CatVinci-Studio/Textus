// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useIslandNumbers } from "./useIslandNumbers";
import { focusTab, tabsDrawn } from "./focus-tab";
import {
  activateTab,
  resetWindowModelForTests,
  startWindowTabs,
} from "../../engine/layout/store";

afterEach(() => {
  cleanup();
  resetWindowModelForTests();
  document.body.replaceChildren();
});

it("puts the focus in a tab brought to the front when it would be lost (Ctrl+Tab, a close)", async () => {
  document.body.innerHTML = `<div class="main-pane"><div data-tab-id="a"></div><div data-tab-id="b"><textarea></textarea></div></div>`;
  startWindowTabs([{ id: "a" }, { id: "b" }], () => ({ id: "blank" }));
  renderHook(() => useIslandNumbers(() => {}));
  act(() => activateTab("b"));
  // Once the islands have drawn it - not a number of frames later.
  expect(document.activeElement?.tagName).toBe("BODY");
  act(() => tabsDrawn());
  expect(document.activeElement?.tagName).toBe("TEXTAREA");
});

it("holds the keys on a tab's pill until a field to type in is drawn in it", async () => {
  document.body.innerHTML = `<div class="tab-pill" data-tab="b" tabindex="0"></div><div class="main-pane"><div data-tab-id="a"></div><div data-tab-id="b"></div></div>`;
  startWindowTabs([{ id: "a" }, { id: "b" }], () => ({ id: "blank" }));
  renderHook(() => useIslandNumbers(() => {}));
  act(() => activateTab("b"));
  act(() => tabsDrawn());
  expect(document.activeElement?.className).toBe("tab-pill");
  document
    .querySelector('[data-tab-id="b"]')!
    .append(document.createElement("textarea"));
  await act(async () => {});
  expect(document.activeElement?.tagName).toBe("TEXTAREA");
});

it("stops watching a tab for a field once it leaves the front", async () => {
  document.body.innerHTML = `<div class="tab-pill" data-tab="b" tabindex="0"></div><div class="main-pane"><div data-tab-id="a"></div><div data-tab-id="b"></div></div>`;
  startWindowTabs([{ id: "a" }, { id: "b" }], () => ({ id: "blank" }));
  act(() => activateTab("b"));
  focusTab("b", false);
  act(() => tabsDrawn());
  const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
  // Another tab to the front, no one asking to focus it.
  act(() => activateTab("a"));
  act(() => tabsDrawn());
  expect(disconnect).toHaveBeenCalled();
  disconnect.mockRestore();
});
