// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindKeys,
  installKeyRouter,
  pushKeyScope,
  resetKeyRouterForTests,
} from "./key-router";
import { lastInput, resetInputModalityForTests } from "./input-modality";

installKeyRouter(true);

afterEach(() => {
  resetKeyRouterForTests();
  resetInputModalityForTests();
  document.body.innerHTML = "";
});

/** Presses `key` (with Ctrl) on `target`, as the browser sends it. */
function press(key: string, target: EventTarget = document.body, ctrl = true) {
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: ctrl,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe("the key router", () => {
  it("runs the first binding in its order, its key's default prevented", () => {
    const first = vi.fn();
    const second = vi.fn();
    bindKeys([{ test: (k) => k.combo === "mod+j", run: first }]);
    bindKeys([{ test: (k) => k.combo === "mod+j", run: second }]);
    expect(press("j").defaultPrevented).toBe(true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("offers a key to the innermost scope first: one taking it, one leaving it to its controls", () => {
    const run = vi.fn();
    bindKeys([{ test: () => true, run }]);
    const leave = pushKeyScope({ owns: () => true });
    const took = vi.fn(() => true);
    const close = pushKeyScope({ key: took });
    expect(press("j").defaultPrevented).toBe(true);
    expect(took).toHaveBeenCalledTimes(1);
    close();
    expect(press("j").defaultPrevented).toBe(false);
    expect(run).not.toHaveBeenCalled();
    leave();
    press("j");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs an after-page binding only for a key nothing on the page took", () => {
    const run = vi.fn();
    bindKeys([{ test: (k) => k.combo === "mod+b", run, afterPage: true }]);
    const field = document.createElement("div");
    document.body.append(field);
    field.addEventListener("keydown", (e) => e.preventDefault(), {
      once: true,
    });
    press("b", field);
    expect(run).not.toHaveBeenCalled();
    press("b", field);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps the engine's reload and print keys, yet runs a binding on one", () => {
    expect(press("r").defaultPrevented).toBe(true);
    expect(press("F5", document.body, false).defaultPrevented).toBe(true);
    const run = vi.fn();
    bindKeys([{ test: (k) => k.combo === "mod+p", run }]);
    press("p");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("knows how the user last reached the window", () => {
    expect(lastInput()).toBeNull();
    press("a", document.body, false);
    expect(lastInput()).toBe("key");
    window.dispatchEvent(new Event("pointerdown"));
    expect(lastInput()).toBe("pointer");
  });
});
