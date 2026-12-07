// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useNavHistory } from "./useNavHistory";
import { navHistory, takeArrival } from "../editor/nav-history";
import type { DocTab } from "../editor/document/doc-tabs";

vi.mock("../platform/os", async (actual) => ({
  ...(await actual<typeof import("../platform/os")>()),
  modIsMeta: () => false,
}));

afterEach(() => {
  document.body.innerHTML = "";
});

it("Back to another tab hands its place to its pane, not to a later frame", () => {
  document.body.innerHTML = `<div class="main-pane"><div data-tab-id="a"><div class="editor-scroll"></div></div></div>`;
  const scroller = document.querySelector<HTMLElement>(".editor-scroll")!;
  const tabs = [{ id: "a" }, { id: "b" }] as DocTab[];
  const setActiveTabId = vi.fn();
  const frames = vi.spyOn(window, "requestAnimationFrame");
  renderHook(() =>
    useNavHistory({
      tabsRef: { current: tabs },
      activeTabId: "b",
      setActiveTabId,
    }),
  );
  navHistory.leave({ tabId: "a", place: { block: 7, into: 12 } });
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      altKey: true,
      bubbles: true,
    }),
  );
  expect(setActiveTabId).toHaveBeenCalledWith("a");
  expect(takeArrival("a")).toEqual({ block: 7, into: 12 });
  expect(takeArrival("a")).toBeUndefined();
  expect(scroller.scrollTop).toBe(0);
  expect(frames).not.toHaveBeenCalled();
  frames.mockRestore();
});
