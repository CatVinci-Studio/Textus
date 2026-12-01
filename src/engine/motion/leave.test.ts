import { describe, expect, it, vi } from "vitest";
import { removeWhenGone } from "./leave";
import { standIn } from "../../utils/stand-in";

describe("removeWhenGone", () => {
  it("takes out at once what has nothing running", () => {
    const remove = vi.fn();
    removeWhenGone(standIn<Element>({ getAnimations: () => [] }), 100, remove);
    expect(remove).toHaveBeenCalledOnce();
  });

  it("waits for its animations, and only once", async () => {
    let finish!: () => void;
    const finished = new Promise<void>((r) => (finish = r));
    const remove = vi.fn();
    vi.useFakeTimers();
    removeWhenGone(
      standIn<Element>({ getAnimations: () => [{ finished }] }),
      100,
      remove,
    );
    expect(remove).not.toHaveBeenCalled();
    finish();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(remove).toHaveBeenCalledOnce();
  });

  it("goes after its time if the animation never ends", () => {
    vi.useFakeTimers();
    const remove = vi.fn();
    removeWhenGone(
      standIn<Element>({
        getAnimations: () => [{ finished: new Promise(() => {}) }],
      }),
      100,
      remove,
    );
    vi.advanceTimersByTime(149);
    expect(remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    expect(remove).toHaveBeenCalledOnce();
  });
});
