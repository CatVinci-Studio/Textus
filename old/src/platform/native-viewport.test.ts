// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyNativeViewport,
  keyboardUp,
  NATIVE_VIEWPORT_EVENT,
  whenKeyboardDown,
  type NativeViewport,
} from "./native-viewport";

const told = (patch: Partial<NativeViewport>): NativeViewport => {
  const viewport = {
    top: 47,
    right: 0,
    bottom: 34,
    left: 0,
    keyboard: 0,
    hardwareKeyboard: false,
    fontScale: 1,
    ...patch,
  };
  window.__textusNative = viewport;
  window.dispatchEvent(new Event(NATIVE_VIEWPORT_EVENT));
  return viewport;
};

afterEach(() => delete window.__textusNative);

describe("what the app says about the page's window", () => {
  it("puts the insets on the root, the foot's under the keyboard taken away", () => {
    const root = document.createElement("div");
    applyNativeViewport(told({}), root);
    expect(root.style.getPropertyValue("--native-safe-top")).toBe("47px");
    expect(root.style.getPropertyValue("--native-safe-bottom")).toBe("34px");
    expect(root.classList.contains("keyboard-up")).toBe(false);
    applyNativeViewport(told({ keyboard: 300 }), root);
    expect(root.style.getPropertyValue("--native-safe-bottom")).toBe("0px");
    expect(root.classList.contains("keyboard-up")).toBe(true);
  });

  it("counts a hardware keyboard's shortcut strip as no keyboard up", () => {
    told({ keyboard: 55, hardwareKeyboard: true });
    expect(keyboardUp()).toBe(false);
    told({ keyboard: 55 });
    expect(keyboardUp()).toBe(true);
  });

  it("runs what waits for the keyboard once the app says it is down, with no timer", () => {
    vi.useFakeTimers();
    told({ keyboard: 300 });
    const then = vi.fn();
    whenKeyboardDown(then);
    vi.advanceTimersByTime(5000);
    expect(then).not.toHaveBeenCalled();
    told({ keyboard: 0 });
    expect(then).toHaveBeenCalledTimes(1);
    told({ keyboard: 300 });
    told({ keyboard: 0 });
    expect(then).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
