// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ownerOf } from "../ui/scroll/scroll-owner";
import { ownDocumentScroller } from "./document-scroller";
import { standIn } from "../platform/utils/stand-in";

// The owners' one observer: its callback is what a round of layout calls.
const rounds: ResizeObserverCallback[] = [];
vi.stubGlobal(
  "ResizeObserver",
  class {
    constructor(cb: ResizeObserverCallback) {
      rounds.push(cb);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(() => document.body.replaceChildren());

/** A preview's page: a column of 100 px blocks, the second a placeholder
 *  about to be drawn, scrolled 150 px down. */
function preview() {
  const scroller = document.createElement("div");
  const column = scroller.appendChild(document.createElement("div"));
  const blocks = column.appendChild(document.createElement("div"));
  blocks.className = "ProseMirror";
  document.body.append(scroller);
  const state = { top: 150, heights: [100, 100, 100, 100, 100, 100] };
  Object.defineProperty(scroller, "scrollTop", {
    get: () => state.top,
    set: (v: number) => (state.top = v),
  });
  Object.defineProperties(scroller, {
    clientHeight: { get: () => 300 },
    scrollHeight: { get: () => 2000 },
  });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 300, height: 300 }) as DOMRect;
  const els = state.heights.map((_, i) => {
    const el = blocks.appendChild(document.createElement("p"));
    el.getBoundingClientRect = () => {
      const y = state.heights.slice(0, i).reduce((a, b) => a + b, 0);
      const top = y - state.top;
      return { top, bottom: top + state.heights[i]!, height: 100 } as DOMRect;
    };
    el.getClientRects = () => [el.getBoundingClientRect()] as never;
    return el;
  });
  els[2]!.className = "lazy-block";
  return { scroller, column, els, state };
}

describe("a scroller a document is drawn in", () => {
  it("never holds a placeholder about to be drawn as its reading anchor", () => {
    const p = preview();
    const stop = ownDocumentScroller(p.scroller, p.column);
    const anchor = ownerOf(p.scroller)!.anchorNow();
    expect(anchor?.kind === "block" && anchor.el).toBe(p.els[3]);
    stop();
  });

  it("holds its reading place as its column changes width", () => {
    const p = preview();
    const stop = ownDocumentScroller(p.scroller, p.column);
    const owner = ownerOf(p.scroller)!;
    p.scroller.dispatchEvent(new Event("scroll"));
    const before = p.els[3]!.getBoundingClientRect().top;
    // Narrower: the blocks above rewrap taller.
    p.state.heights[0] = 180;
    p.state.heights[1] = 180;
    rounds.at(-1)!(
      [standIn<ResizeObserverEntry>({ target: p.column })],
      {} as ResizeObserver,
    );
    expect(p.els[3]!.getBoundingClientRect().top).toBe(before);
    expect(owner.anchor()).not.toBeNull();
    stop();
  });
});
