import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setActiveDocument, type ActiveDocumentAccess } from "../app-bridge";
import type { PluginManifest } from "../store/manifest-types";
import { activate } from "./activation";
import { hasHoverProviders, provideHover } from "./hover-providers";
import { standIn } from "../../../platform/utils/stand-in";

const manifest = (activationEvents: string[]) =>
  standIn<PluginManifest>({
    activationEvents,
    contributes: { embeds: [] },
  });

const editor = {} as ActiveDocumentAccess;

// An engine that says when it is idle: soon after it is asked.
beforeEach(() => {
  vi.stubGlobal("requestIdleCallback", (cb: () => void) => setTimeout(cb));
});
afterEach(() => {
  setActiveDocument(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a plugin that starts with a document in front (onEditor)", () => {
  it("waits for an editor to come to the front, asking nothing until then", () => {
    vi.useFakeTimers();
    const start = vi.fn(async () => {});
    const stops = activate("a.marks", manifest(["onEditor"]), start);
    vi.advanceTimersByTime(10_000);
    expect(start).not.toHaveBeenCalled();
    // Nothing keeps looking while it waits.
    expect(vi.getTimerCount()).toBe(0);
    setActiveDocument(editor);
    vi.runAllTimers();
    expect(start).toHaveBeenCalledTimes(1);
    setActiveDocument(null);
    setActiveDocument(editor);
    vi.runAllTimers();
    expect(start).toHaveBeenCalledTimes(1);
    stops.forEach((stop) => stop());
  });

  it("starts at once, when idle, with a document already in front", () => {
    vi.useFakeTimers();
    setActiveDocument(editor);
    const start = vi.fn(async () => {});
    activate("a.marks", manifest(["onEditor"]), start);
    vi.runAllTimers();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("withdrawn before then, never starts", () => {
    vi.useFakeTimers();
    const start = vi.fn(async () => {});
    activate("a.marks", manifest(["onEditor"]), start).forEach((stop) =>
      stop(),
    );
    setActiveDocument(editor);
    vi.runAllTimers();
    expect(start).not.toHaveBeenCalled();
  });
});

describe("the activation events", () => {
  it("start a plugin at once for onStartupFinished and *", () => {
    for (const event of ["onStartupFinished", "*"]) {
      const start = vi.fn(async () => {});
      activate("a.now", manifest([event]), start);
      expect(start).toHaveBeenCalledTimes(1);
    }
  });

  it("start an onHover plugin on the first hover", async () => {
    const start = vi.fn(async () => {});
    activate("a.cards", manifest(["onHover"]), start);
    expect(hasHoverProviders()).toBe(true);
    await provideHover({ type: "link", url: "https://a.b" });
    expect(start).toHaveBeenCalledTimes(1);
    expect(hasHoverProviders()).toBe(false);
  });

  it("ignore an event they don't know", () => {
    const start = vi.fn(async () => {});
    expect(activate("a.x", manifest(["onSomething"]), start)).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });
});
