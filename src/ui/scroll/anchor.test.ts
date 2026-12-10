// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { standIn } from "../../platform/utils/stand-in";

// A slide half-way through: its animation, as the engine reports it.
const running = vi.hoisted(() => ({ progress: 0.5 }));
vi.mock("../motion/motion", async (original) => ({
  ...(await original<typeof import("../motion/motion")>()),
  motionAllowed: () => true,
  animate: (el: Element, _frames: Keyframe[], options: { id?: string }) => {
    const animation = standIn<Animation>({
      id: options.id,
      playState: "running",
      effect: standIn<AnimationEffect>({
        getComputedTiming: () => ({ progress: running.progress }),
      }),
      cancel() {},
    });
    (el as HTMLElement).getAnimations = () => [animation];
    return animation;
  },
}));

const { blockAnchor, anchorOffset } = await import("./anchor");
const { slide } = await import("../motion/flip");

describe("a block anchor taken mid-slide", () => {
  it("is where the block is laid out, not where the slide draws it", () => {
    const parent = document.createElement("div");
    const el = parent.appendChild(document.createElement("p"));
    document.body.append(parent);
    // Laid out at 200; drawn 30 px lower by a slide from 60 px off.
    let drawnAt = 230;
    el.getBoundingClientRect = () =>
      ({ top: drawnAt, bottom: drawnAt + 50, height: 50 }) as DOMRect;
    slide(el, 0, 60);
    const anchor = blockAnchor(el, parent, 200, 0);
    // The slide lands; nothing else moved: nothing to put back.
    running.progress = 1;
    drawnAt = 200;
    expect(anchorOffset(anchor, 0, false)).toBe(0);
  });
});
