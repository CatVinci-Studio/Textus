// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const updateWindow = vi.fn(() => Promise.resolve());
vi.mock("../../platform/ipc", () => ({ session: { updateWindow } }));
vi.mock("../../platform/capabilities", async (real) => ({
  ...(await real<object>()),
  canUseWindows: true,
}));
vi.mock("../../editor/document/reload-tabs", () => ({
  startupRestored: () => true,
  subscribeStartupRestored: () => () => {},
}));

const { useWindowSession } = await import("./window-session");
const { setTabZoom, zoomLanded } = await import("../../ui/zoom/tab-zoom");

describe("the window's session and the zoom", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps a zoom once it lands, not one set on the way however long it stays", () => {
    renderHook(() => useWindowSession([], "/w"));
    updateWindow.mockClear();
    // A pinch's fingers held still part way: the zoom set, not landed.
    act(() => setTabZoom("t1", 1.3));
    act(() => vi.advanceTimersByTime(5000));
    expect(updateWindow).not.toHaveBeenCalled();
    act(() => zoomLanded());
    expect(updateWindow).toHaveBeenCalledOnce();
  });
});
