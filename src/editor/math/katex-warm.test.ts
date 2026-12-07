import { describe, expect, it, vi } from "vitest";
import { katexLoaded } from "./katex-loader";
import { startWarming } from "../../platform/lazy/lazy-module";

vi.mock("./katex-bundle", () => ({ default: { renderToString: () => "" } }));

describe("KaTeX before the first formula", () => {
  it("loads once the window is idle after startup", async () => {
    // Loaded only by the first document with maths, that document opened
    // to an empty sheet while it came.
    vi.useFakeTimers();
    // An engine that says when it is idle: soon after it is asked.
    vi.stubGlobal("requestIdleCallback", (cb: () => void) => setTimeout(cb));
    startWarming();
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await vi.waitFor(() => expect(katexLoaded()).toBe(true));
  });
});
