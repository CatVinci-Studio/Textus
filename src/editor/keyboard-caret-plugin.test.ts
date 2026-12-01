// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { NATIVE_VIEWPORT_EVENT } from "../platform/native-viewport";

const { closeViews, openView } = await import("./editor-view-kit");

afterEach(async () => {
  delete window.__textusNative;
  await closeViews();
});

const resize = (height: number) => {
  Object.defineProperty(window, "innerHeight", {
    value: height,
    configurable: true,
  });
  window.dispatchEvent(new Event("resize"));
};

const keyboard = (px: number) => {
  window.__textusNative = {
    top: 0,
    right: 0,
    bottom: 34,
    left: 0,
    keyboard: px,
    hardwareKeyboard: false,
    fontScale: 1,
  };
  window.dispatchEvent(new Event(NATIVE_VIEWPORT_EVENT));
};

describe("the keyboard rising", () => {
  it("brings the caret back at once, and again when the page shrinks while it is up", async () => {
    const t = await openView("one\n\ntwo");
    vi.spyOn(t.view, "hasFocus").mockReturnValue(true);
    const scrolled = vi.fn();
    const dispatch = t.view.dispatch.bind(t.view);
    t.view.dispatch = (tr) => {
      if (tr.scrolledIntoView) scrolled();
      dispatch(tr);
    };
    resize(800);
    keyboard(320);
    expect(scrolled).toHaveBeenCalledTimes(1);
    // Told again while up: nothing new.
    keyboard(320);
    expect(scrolled).toHaveBeenCalledTimes(1);
    // A suggestion bar over the keyboard.
    resize(760);
    expect(scrolled).toHaveBeenCalledTimes(2);
    keyboard(0);
    resize(1100);
    expect(scrolled).toHaveBeenCalledTimes(2);
  });
});
