// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { standIn } from "../../platform/utils/stand-in";

import { whenGone } from "./exit";

/** An element with `running` animations, each finite unless `loops`. */
function withAnimations(
  ...running: { finished: Promise<unknown>; loops?: boolean }[]
) {
  return standIn<Element>({
    getAnimations: () =>
      running.map(({ finished, loops }) => ({
        finished,
        playState: "running",
        effect: {
          getComputedTiming: () => ({ endTime: loops ? Infinity : 200 }),
        },
      })),
  });
}

const never = () => new Promise(() => {});
let hidden = false;
Object.defineProperty(document, "hidden", { get: () => hidden });

afterEach(() => {
  hidden = false;
});

describe("an exit's end", () => {
  it("is at once where nothing runs", () => {
    const done = vi.fn();
    whenGone(withAnimations(), done);
    expect(done).toHaveBeenCalledOnce();
  });

  it("waits for its animations, once", async () => {
    let finish!: () => void;
    const finished = new Promise<void>((r) => (finish = r));
    const done = vi.fn();
    whenGone(withAnimations({ finished }), done);
    expect(done).not.toHaveBeenCalled();
    finish();
    await finished;
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
  });

  it("doesn't wait for a loop inside (a spinner)", () => {
    const done = vi.fn();
    whenGone(withAnimations({ finished: never(), loops: true }), done);
    expect(done).toHaveBeenCalledOnce();
  });

  it("comes as the window is hidden, where the animation would never end - no timer", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    whenGone(withAnimations({ finished: never() }), done);
    vi.advanceTimersByTime(60_000);
    expect(done).not.toHaveBeenCalled();
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(done).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("is at once in a hidden window", () => {
    hidden = true;
    const done = vi.fn();
    whenGone(withAnimations({ finished: never() }), done);
    expect(done).toHaveBeenCalledOnce();
  });

  it("is never told once let go (the exit undone)", () => {
    const done = vi.fn();
    const letGo = whenGone(withAnimations({ finished: never() }), done);
    letGo();
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(done).not.toHaveBeenCalled();
  });
});
