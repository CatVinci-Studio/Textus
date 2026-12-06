// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindKeys,
  closeLayer,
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

  it("closes the innermost layer on an Escape the page left, and on Back", () => {
    const dialog = vi.fn();
    const sheet = vi.fn();
    pushKeyScope({ owns: () => true, close: dialog, modal: true });
    const offSheet = pushKeyScope({ close: sheet });
    const escape = () => press("Escape", document.body, false);
    expect(escape().defaultPrevented).toBe(true);
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(dialog).not.toHaveBeenCalled();
    // A field that took its own Escape keeps it.
    const field = document.createElement("input");
    document.body.append(field);
    field.addEventListener("keydown", (e) => e.preventDefault(), {
      once: true,
    });
    press("Escape", field, false);
    expect(sheet).toHaveBeenCalledTimes(1);
    offSheet();
    expect(closeLayer()).toBe(true);
    expect(dialog).toHaveBeenCalledTimes(1);
  });

  it("passes an Escape by a layer it isn't aimed at", () => {
    const bar = vi.fn();
    const under = vi.fn();
    pushKeyScope({ close: under });
    pushKeyScope({ close: bar, escapeFrom: (at) => at?.id === "bar" });
    press("Escape", document.body, false);
    expect(bar).not.toHaveBeenCalled();
    expect(under).toHaveBeenCalledTimes(1);
  });

  it("behind a modal dialog runs only the bindings marked always (Quit)", () => {
    const quit = vi.fn();
    const save = vi.fn();
    bindKeys([
      { test: (k) => k.combo === "mod+q", run: quit, always: true },
      { test: (k) => k.combo === "mod+s", run: save },
    ]);
    const close = pushKeyScope({ owns: () => true, modal: true });
    press("q");
    press("s");
    expect(quit).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    close();
    // A scope that isn't modal (a plugin holding the keys) keeps them all.
    pushKeyScope({ owns: () => true });
    press("q");
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it("runs an after-page binding on a key kept from the engine", () => {
    const run = vi.fn();
    bindKeys([{ test: (k) => k.combo === "mod+r", run, afterPage: true }]);
    expect(press("r").defaultPrevented).toBe(true);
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
