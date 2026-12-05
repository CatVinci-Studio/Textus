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
function page(count: number, blocks = "<p>x</p>".repeat(count)) {
  document.body.innerHTML = `<div data-tab-id="t"><div class="editor-scroll"><div class="editor-content" data-frame-column><div class="milkdown" style="font-size: 16px"><div class="ProseMirror">${blocks}</div></div></div></div></div>`;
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
  const children = Array.from(
    document.querySelectorAll<HTMLElement>(".ProseMirror > *"),
  );
  children.forEach((block, i) => {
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
    blocks: children,
    made,
  };
}

/** The column's transform: the picture drawn, or none (scale 1). */
const drawn = (tab: HTMLElement) =>
  tab.querySelector<HTMLElement>(".editor-content")!.style.transform;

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

  it("pays a slow layout back with frames drawn as a picture, then lays out again", () => {
    const { tab } = page(200);
    // Each layout costs what `cost` says, on a clock of its own.
    let clock = 0;
    let cost = 30;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const laid: number[] = [];
    const pinch = startLivePinch(tab, 1, 300, 150, (zoom) => {
      laid.push(zoom);
      clock += cost;
    })!;
    const frames = [1.1, 1.2, 1.3, 1.4, 1.5, 1.6].map((zoom) => {
      if (zoom === 1.4) cost = 5;
      const out = pinch.to(zoom);
      return { out, drawn: drawn(tab) };
    });
    // 30 ms is 18 over a frame's share: two frames drawn as a picture of
    // the page at 1.1, then a layout at the zoom of the moment, and from
    // there (5 ms) one every frame.
    expect(frames.map((f) => f.out)).toEqual([
      true,
      false,
      false,
      true,
      true,
      true,
    ]);
    expect(laid).toEqual([1.1, 1.4, 1.5, 1.6]);
    expect(frames[1]!.drawn).toContain("scale(1.09091)");
    expect(frames[3]!.drawn).toBe("translateX(0px) scale(1)");
    pinch.end(() => {});
    expect(drawn(tab)).toBe("");
    expect(tab.querySelector('.editor-content[aria-hidden="true"]')).toBeNull();
  });

  it("holds a drawn formula at its box, scaled, and grows a heading from its own size", () => {
    const { tab, made } = page(
      0,
      '<p>x</p><h3 style="font-size: 20px">h</h3><div class="math-block-rendered">m</div><p>x</p>',
    );
    const pinch = startLivePinch(tab, 1, 300, 150, () => {})!;
    pinch.to(1.5);
    const [, heading, formula] = Array.from(made.values());
    expect(heading!.keyframes[0]).toMatchObject({
      "--content-zoom": "1.5",
      fontSize: "1.25em",
    });
    // The formula keeps the zoom the pinch began at, drawn 1.5 times its
    // box, laid out as tall: no layout inside it.
    expect(formula!.keyframes[0]!["--content-zoom"]).toBeUndefined();
    // No variable at all: WebKit drops an animated bottom margin beside one.
    expect(
      Object.keys(formula!.keyframes[0]!).filter((k) => k.startsWith("--")),
    ).toEqual([]);
    expect(formula!.keyframes[0]).toMatchObject({
      transform: "scale(1.5)",
      height: "150px",
    });
    const rule = document.head.querySelector("style")!.textContent!;
    expect(rule).toMatch(
      /:nth-child\(3\) \{[^}]*width: 600px !important;[^}]*contain: size layout style/,
    );
    pinch.end(() => {});
  });
});
