// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { back, installBack, onBack } from "./back";
import {
  pushKeyScope,
  resetKeyRouterForTests,
} from "../../platform/utils/keys/key-router";
import { lastInput } from "../../platform/utils/keys/input-modality";

const pressed = vi.hoisted(() => ({ handler: null as null | (() => void) }));
const toBackground = vi.hoisted(() => vi.fn());
vi.mock("../../platform/capabilities", () => ({ hasSystemBack: true }));
vi.mock("../../platform/native-files", () => ({
  nativeFiles: {
    toBackground,
    onBack: (handler: () => void) => (pressed.handler = handler),
  },
}));

afterEach(() => {
  resetKeyRouterForTests();
});

describe("Android's Back", () => {
  it("closes the innermost layer open, before anything else, with no key made up", () => {
    const dialog = vi.fn();
    const sheet = vi.fn();
    pushKeyScope({ owns: () => true, close: dialog });
    // A key scope that is no layer (Settings' ⌘F) is passed by.
    pushKeyScope({ key: () => false });
    const offSheet = pushKeyScope({ close: sheet });
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    const sidebar = vi.fn(() => true);
    const off = onBack(sidebar);
    expect(back()).toBe(true);
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(dialog).not.toHaveBeenCalled();
    expect(sidebar).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    expect(lastInput()).toBeNull();
    offSheet();
    expect(back()).toBe(true);
    expect(dialog).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", heard);
    off();
  });

  it("then the newest closer that closes something, else nothing", () => {
    const older = vi.fn(() => true);
    const newer = vi.fn(() => false);
    const offOlder = onBack(older);
    const offNewer = onBack(newer);
    expect(back()).toBe(true);
    expect(newer).toHaveBeenCalled();
    expect(older).toHaveBeenCalled();
    offOlder();
    offNewer();
    expect(back()).toBe(false);
  });

  it("answers Tauri's back-button event: the app to the background only with nothing open", () => {
    installBack();
    const close = vi.fn(() => true);
    const off = onBack(close);
    pressed.handler!();
    expect(close).toHaveBeenCalled();
    expect(toBackground).not.toHaveBeenCalled();
    off();
    pressed.handler!();
    expect(toBackground).toHaveBeenCalledTimes(1);
  });
});
