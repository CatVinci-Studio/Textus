import { describe, expect, it, vi } from "vitest";
import {
  lazyModule,
  loadedModules,
  startWarming,
  whenIdle,
} from "./lazy-module";

describe("lazyModule", () => {
  it("loads on first use, once, and says so", async () => {
    const loader = vi.fn(async () => ({ value: 1 }));
    const mod = lazyModule("test:once", loader);
    expect(loader).not.toHaveBeenCalled();
    expect(mod.peek()).toBeUndefined();
    expect(loadedModules()).not.toContain("test:once");
    const [a, b] = await Promise.all([mod.load(), mod.load()]);
    expect(a).toBe(b);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(mod.peek()).toEqual({ value: 1 });
    expect(loadedModules()).toContain("test:once");
  });

  it("tries again after a failed load", async () => {
    let calls = 0;
    const mod = lazyModule("test:retry", async () => {
      if (++calls === 1) throw new Error("offline");
      return "ok";
    });
    await expect(mod.load()).rejects.toThrow("offline");
    expect(await mod.load()).toBe("ok");
  });

  it("forgets a dropped module", async () => {
    const mod = lazyModule("test:drop", async () => 1);
    await mod.load();
    mod.drop();
    expect(loadedModules()).not.toContain("test:drop");
  });

  it("warms a warm module once the window is idle, not before", async () => {
    vi.useFakeTimers();
    // An engine that says when it is idle: soon after it is asked.
    vi.stubGlobal("requestIdleCallback", (cb: () => void) => setTimeout(cb));
    const order: string[] = [];
    const loader = vi.fn(async () => order.push("warm"));
    lazyModule("test:warm", loader, { warm: true });
    lazyModule("test:first", async () => order.push("first"), {
      warm: "first",
    });
    const cold = vi.fn(async () => 2);
    lazyModule("test:cold", cold);
    await vi.advanceTimersByTimeAsync(5000);
    expect(loader).not.toHaveBeenCalled();
    startWarming();
    await vi.advanceTimersByTimeAsync(5000);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["first", "warm"]);
    expect(cold).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("whenIdle, in an engine with no requestIdleCallback (WebKit)", () => {
  it("runs once the next frame is drawn, not after a fixed pause", async () => {
    const page = globalThis as {
      requestIdleCallback?: unknown;
      requestAnimationFrame?: (cb: FrameRequestCallback) => number;
    };
    const kept = { ...page };
    delete page.requestIdleCallback;
    let frame: FrameRequestCallback | undefined;
    page.requestAnimationFrame = (cb) => {
      frame = cb;
      return 1;
    };
    // No pause passes: only the frame lets it run.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const run = vi.fn();
      whenIdle(run);
      await Promise.resolve();
      expect(run).not.toHaveBeenCalled();
      frame!(0);
      await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
      page.requestIdleCallback = kept.requestIdleCallback;
      page.requestAnimationFrame = kept.requestAnimationFrame;
    }
  });
});
