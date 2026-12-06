// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { keptInReach } from "./pinch-picture";

const owner = {
  // A landing runs at once here: the page's frame is the owner's.
  begin: vi.fn(() => (landing?: { mutate: () => void }) => landing?.mutate()),
  change: vi.fn((_why: string, mutate: () => void) => mutate()),
};
vi.mock("../engine/scroll/scroll-owner", () => ({ ownerOf: () => owner }));
vi.mock("./zoom-hold", () => ({ zoomAnchor: () => ({ kind: "top" }) }));

const { startLivePinch } = await import("./live-pinch");

/** A tab whose page has `count` blocks. */
function page(count: number) {
  document.body.innerHTML = `<div data-tab-id="t"><div class="editor-scroll"><div class="editor-content" data-frame-column><div class="milkdown" style="font-size: 16px"><div class="ProseMirror">${"<p>x</p>".repeat(count)}</div></div></div></div></div>`;
  const tab = document.querySelector<HTMLElement>("[data-tab-id]")!;
  return {
    tab,
    frame: tab.querySelector<HTMLElement>(".editor-content")!,
    markup: () => tab.querySelector(".ProseMirror")!.outerHTML,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("a pinch over a rendered document", () => {
  it("draws the page scaled and lays nothing out until it lands", () => {
    const { tab, frame, markup } = page(200);
    const before = markup();
    const pinch = startLivePinch(tab, 1, 300, 150)!;
    pinch.to(1.3);
    pinch.to(1.6);
    expect(frame.style.transform).toContain("scale(");
    expect(frame.hasAttribute("data-live-pinch")).toBe(true);
    // The page itself untouched: no block styled, hidden or moved.
    expect(markup()).toBe(before);
    expect(tab.style.getPropertyValue("--content-zoom")).toBe("");
    expect(owner.change).not.toHaveBeenCalled();
  });

  it("lands in one change that sets the zoom, the picture gone", () => {
    const { tab, frame } = page(20);
    const pinch = startLivePinch(tab, 1, 300, 150)!;
    pinch.to(1.4);
    const land = vi.fn(() => {
      // The picture is off before the zoom is laid out.
      expect(frame.style.transform).toBe("");
    });
    pinch.end(land, true);
    expect(land).toHaveBeenCalledTimes(1);
    expect(owner.change).toHaveBeenCalledTimes(1);
    expect(owner.change.mock.calls[0]![0]).toBe("zoom");
    expect(frame.hasAttribute("data-live-pinch")).toBe(false);
    expect(tab.querySelector(".editor-content + .editor-content")).toBeNull();
  });

  it("has no picture in Source mode or split view", () => {
    const { tab } = page(5);
    tab.appendChild(document.createElement("div")).className = "source-view";
    expect(startLivePinch(tab, 1, 300, 150)).toBeNull();
  });
});

describe("the picture kept within a scroll's reach", () => {
  it("is left where the fingers put it while the text covers the screen", () => {
    expect(keptInReach(-500, 900, 40, 700)).toBe(0);
  });

  it("is moved up when the text's top would come below where it starts", () => {
    expect(keptInReach(120, 900, 40, 700)).toBe(-80);
  });

  it("is moved down when the text's end would come above where it ends", () => {
    expect(keptInReach(-500, 600, 40, 700)).toBe(100);
  });

  it("keeps a text shorter than the screen at its top", () => {
    expect(keptInReach(40, 300, 40, 700)).toBe(0);
    expect(keptInReach(10, 300, 40, 700)).toBe(30);
  });
});
