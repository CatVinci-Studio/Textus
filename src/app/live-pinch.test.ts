// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { standIn } from "../utils/stand-in";

const owner = {
  // A landing runs at once here: the page's frame is the owner's.
  begin: vi.fn(() => (landing?: { mutate: () => void }) => landing?.mutate()),
  holdNow: vi.fn(),
  change: vi.fn((_why: string, mutate: () => void) => mutate()),
};
vi.mock("../engine/scroll/scroll-owner", () => ({ ownerOf: () => owner }));
vi.mock("./zoom-hold", () => ({ zoomAnchor: () => ({ kind: "top" }) }));

const { startLivePinch } = await import("./live-pinch");

interface Made {
  keyframes: Keyframe[];
  cancelled: boolean;
}

/** A tab whose page has `count` blocks 100 px tall in a 300 px scroller
 *  scrolled to the middle, and `Element.animate` recorded. */
function page(count: number) {
  document.body.innerHTML = `<div data-tab-id="t"><div class="editor-scroll"><div class="editor-content" data-frame-column><div class="milkdown"><div class="ProseMirror">${"<p>x</p>".repeat(count)}</div></div></div></div></div>`;
  const scroller = document.querySelector<HTMLElement>(".editor-scroll")!;
  const middle = (count / 2) * 100;
  const rect = (top: number, height: number) =>
    ({
      top,
      bottom: top + height,
      height,
      width: 600,
      left: 0,
      right: 600,
    }) as DOMRect;
  scroller.getBoundingClientRect = () => rect(0, 300);
  const blocks = Array.from(
    document.querySelectorAll<HTMLElement>(".ProseMirror > p"),
  );
  blocks.forEach((block, i) => {
    block.getBoundingClientRect = () => rect(i * 100 - middle, 100);
  });
  const made = new Map<Element, Made>();
  Element.prototype.animate = function (this: Element, keyframes) {
    const entry: Made = {
      keyframes: keyframes as Keyframe[],
      cancelled: false,
    };
    made.set(this, entry);
    return standIn<Animation>({
      pause() {},
      cancel() {
        entry.cancelled = true;
      },
      effect: {
        setKeyframes(next: Keyframe[]) {
          entry.keyframes = next;
        },
      },
    });
  };
  return {
    tab: document.querySelector<HTMLElement>("[data-tab-id]")!,
    blocks,
    made,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  vi.clearAllMocks();
});

describe("a live pinch", () => {
  it("zooms only the blocks it keeps, the column held at the zoom it began at", () => {
    const { tab, blocks, made } = page(200);
    const setZoom = vi.fn();
    const pinch = startLivePinch(tab, 1, 300, 150, setZoom)!;
    pinch.to(1.3);
    const column = tab.querySelector<HTMLElement>(".milkdown")!;
    expect(column.hasAttribute("data-live-pinch")).toBe(true);
    expect(column.style.getPropertyValue("--pinch-zoom")).toBe("1");
    expect(setZoom).toHaveBeenCalledWith(1.3);
    // A few blocks about the screen, not the page.
    expect(made.size).toBeGreaterThan(0);
    expect(made.size).toBeLessThan(20);
    for (const { keyframes } of made.values())
      expect(keyframes[0]!["--content-zoom"]).toBe("1.3");
    // ProseMirror's DOM untouched: no style attribute on a block.
    expect(blocks.some((block) => block.hasAttribute("style"))).toBe(false);
    pinch.end(() => {});
    expect(column.hasAttribute("data-live-pinch")).toBe(false);
    expect(column.style.getPropertyValue("--pinch-zoom")).toBe("");
    expect([...made.values()].every((entry) => entry.cancelled)).toBe(true);
  });

  it("finds its window again when blocks are written in mid-pinch", () => {
    const { tab, blocks, made } = page(200);
    const pinch = startLivePinch(tab, 1, 300, 150, () => {})!;
    pinch.to(1.1);
    const rule = () => document.head.querySelector("style")!.textContent;
    const firstHidden = Number(/-n\+(\d+)/.exec(rule()!)![1]);
    // Ten blocks streamed in at the top, one made anew on screen.
    const root = tab.querySelector(".ProseMirror")!;
    for (let i = 0; i < 10; i++)
      root.prepend(Object.assign(document.createElement("p"), { id: "n" }));
    const anew = document.createElement("p");
    blocks[100]!.replaceWith(anew);
    pinch.to(1.2);
    // The rule moved by the ten, and the block made anew is zoomed too.
    expect(Number(/-n\+(\d+)/.exec(rule()!)![1])).toBe(firstHidden + 10);
    expect(made.get(anew)?.keyframes[0]!["--content-zoom"]).toBe("1.2");
    pinch.end(() => {});
  });

  it("ending in a window just hidden, lands at once, not in a frame that never comes", () => {
    const { tab } = page(200);
    // The page's frame never comes: a landing waits for it.
    owner.begin.mockImplementationOnce(() => () => {});
    const pinch = startLivePinch(tab, 1, 300, 150, () => {})!;
    pinch.to(1.2);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const land = vi.fn();
    pinch.end(land);
    expect(land).toHaveBeenCalledOnce();
    expect(owner.change).toHaveBeenCalled();
    hidden.mockRestore();
  });
});
