// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { standIn } from "../../platform/utils/stand-in";

const runs: { frames: Keyframe[]; finish: () => void }[] = [];
vi.mock("./motion", () => ({
  animate: (_el: Element, frames: Keyframe[]) => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => (finish = resolve));
    runs.push({ frames, finish });
    return standIn<Animation>({
      finished,
      playState: "running",
      cancel() {},
    });
  },
}));
const { useClipReveal, footOf: foot } = await import("./clip-reveal");

afterEach(() => {
  runs.length = 0;
});

/** A bar 48 px tall shut, 90 open (its replace row laid out). */
function bar() {
  const el = document.createElement("div");
  let laid = false;
  Object.defineProperty(el, "offsetHeight", { get: () => (laid ? 90 : 48) });
  return { ref: { current: el }, lay: (on: boolean) => (laid = on) };
}

const footOf = (frame: Keyframe) => foot(String(frame.clipPath));

describe("footOf", () => {
  it("reads the foot however the engine writes the inset", () => {
    expect(foot("inset(-32px -32px 42px -32px round 0px 0px 8px 8px)")).toBe(
      42,
    );
    expect(foot("inset(-32px -32px 9.5px)")).toBe(9.5);
    expect(foot("inset(-32px round 0px 0px 8px 8px)")).toBe(-32);
    expect(foot("none")).toBeNull();
  });
});

describe("useClipReveal", () => {
  it("opening, the part is laid out at once and the box shown growing down to it", () => {
    const b = bar();
    const { result, rerender } = renderHook(
      ({ open }) => {
        const laid = useClipReveal(b.ref, open);
        b.lay(laid);
        return laid;
      },
      { initialProps: { open: false } },
    );
    expect(result.current).toBe(false);
    rerender({ open: true });
    expect(result.current).toBe(true);
    // From its shut foot, 42 px up, to below its shadow.
    expect(footOf(runs[0]!.frames[0]!)).toBe(42);
    expect(footOf(runs[0]!.frames[1]!)).toBeLessThan(0);
  });

  it("folding, the part stays laid out until the box has shrunk back up to it", async () => {
    const b = bar();
    const { result, rerender } = renderHook(
      ({ open }) => {
        const laid = useClipReveal(b.ref, open);
        b.lay(laid);
        return laid;
      },
      { initialProps: { open: false } },
    );
    rerender({ open: true });
    rerender({ open: false });
    expect(result.current).toBe(true);
    const fold = runs[runs.length - 1]!;
    expect(footOf(fold.frames[1]!)).toBe(42);
    await act(async () => fold.finish());
    expect(result.current).toBe(false);
  });
});
