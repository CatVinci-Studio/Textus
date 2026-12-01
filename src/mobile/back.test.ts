// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { back, installBack, onBack } from "./back";
import { standIn } from "../utils/stand-in";

const pressed = vi.hoisted(() => ({ handler: null as null | (() => void) }));
const toBackground = vi.hoisted(() => vi.fn());
vi.mock("../platform/capabilities", () => ({ hasSystemBack: true }));
vi.mock("../platform/native-files", () => ({
  nativeFiles: {
    toBackground,
    onBack: (handler: () => void) => (pressed.handler = handler),
  },
}));

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Android's Back", () => {
  it("closes an open layer as Escape does, before anything else", () => {
    const sheet = document.createElement("div");
    sheet.className = "sheet";
    sheet.getClientRects = () => standIn<DOMRectList>([{}]);
    document.body.append(sheet);
    const escape = vi.fn();
    window.addEventListener("keydown", (e) => e.key === "Escape" && escape());
    const sidebar = vi.fn(() => true);
    const off = onBack(sidebar);
    expect(back()).toBe(true);
    expect(escape).toHaveBeenCalled();
    expect(sidebar).not.toHaveBeenCalled();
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

  it("counts the find bar as a layer: its own Escape closes it", () => {
    const bar = document.createElement("div");
    bar.className = "find-replace-bar";
    bar.getClientRects = () => standIn<DOMRectList>([{}]);
    document.body.append(bar);
    const escape = vi.fn();
    window.addEventListener("keydown", (e) => e.key === "Escape" && escape());
    const step = vi.fn(() => true);
    const off = onBack(step);
    expect(back()).toBe(true);
    expect(escape).toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    off();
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
