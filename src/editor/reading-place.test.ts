// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { Anchor } from "../engine/scroll/anchor";
import type { ScrollOwner } from "../engine/scroll/scroll-owner";
import { standIn } from "../utils/stand-in";

// The zoom the text is drawn at, as a test sets it.
const zoom = vi.hoisted(() => ({ now: 1 }));
vi.mock("../engine/zoom/zoomed-rects", async (original) => ({
  ...(await original<typeof import("../engine/zoom/zoomed-rects")>()),
  zoomAround: () => zoom.now,
  zoomedRectScale: () => 1,
}));

const { goToPlace, placeOf } = await import("./reading-place");

/** Blocks drawn `height` px tall each at the current zoom. */
function blocks(height: number) {
  const root = document.createElement("div");
  for (let i = 0; i < 3; i++) {
    const el = root.appendChild(document.createElement("p"));
    el.getBoundingClientRect = () =>
      ({ top: i * height, bottom: (i + 1) * height, height }) as DOMRect;
  }
  document.body.append(root);
  return root;
}

describe("a reading place", () => {
  it("comes back the same way into its block at another zoom", () => {
    // Read at zoom 2: half-way into block 1, drawn 200 px tall.
    zoom.now = 2;
    const read = blocks(200);
    const anchor: Anchor = {
      kind: "block",
      el: read.children[1]!,
      parent: read,
      index: 1,
      share: 0.5,
      height: 200,
      line: 0,
    };
    const place = placeOf(anchor)!;
    // Back at zoom 1, the block drawn 100 px tall: still half-way in.
    zoom.now = 1;
    const shown = blocks(100);
    const held: Anchor[] = [];
    const owner = standIn<ScrollOwner>({
      scroller: Object.assign(document.createElement("div"), {
        getBoundingClientRect: () => ({ top: 0 }) as DOMRect,
      }),
      hold: (a: Anchor) => held.push(a),
    });
    expect(goToPlace(owner, shown, place)).toBe(true);
    expect(held).toMatchObject([{ kind: "block", share: 0.5 }]);
  });
});
