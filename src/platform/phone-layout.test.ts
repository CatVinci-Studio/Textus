// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isMobileApp: true,
  layoutFollowsWidth: true,
}));
const { isPhoneLayout, layoutClass, onLayoutClass, resetLayoutClass } =
  await import("./phone-layout");

let screenReads = 0;
function windowOf(width: number, screenShort: number) {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
  });
  Object.defineProperty(window, "screen", {
    configurable: true,
    get: () => {
      screenReads++;
      return { width: screenShort, height: 1366 };
    },
  });
}

afterEach(() => {
  resetLayoutClass();
  delete document.documentElement.dataset.uiSize;
});

describe("the layout class", () => {
  it("is measured once per change, however often it is asked", () => {
    windowOf(1024, 1024);
    screenReads = 0;
    for (let i = 0; i < 50; i++) layoutClass();
    expect(screenReads).toBe(1);
    expect(layoutClass()).toBe("tablet");
  });

  it("tells who listens as a split screen crosses the phone's width, once", () => {
    windowOf(1024, 1024);
    const changed = vi.fn();
    const stop = onLayoutClass(changed);
    windowOf(500, 1024);
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(isPhoneLayout()).toBe(true);
    stop();
  });

  it("is a phone's for a phone on its side, and in the interface's own units", async () => {
    windowOf(932, 430);
    expect(layoutClass()).toBe("phone");
    resetLayoutClass();
    windowOf(1024, 1024);
    expect(layoutClass()).toBe("tablet");
    document.documentElement.dataset.uiSize = "xxlarge";
    await Promise.resolve();
    expect(layoutClass()).toBe("phone");
  });
});
