// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@milkdown/kit/prose/view";

// Each read of the drawer's, as the frame runs it: it reads the click's
// caret first.
const reads = vi.hoisted(() => ({ count: 0 }));
vi.mock("../modes/mode-switch", () => ({
  flushDomSelection: () => reads.count++,
}));

import { LazyBlocksDrawer } from "./lazy-blocks-drawer";
import { standIn } from "../../utils/stand-in";
import { ownerOf, ownScroller } from "../../engine/scroll/scroll-owner";

let queued: FrameRequestCallback[] = [];
const frame = () => {
  const due = queued;
  queued = [];
  for (const cb of due) cb(0);
};

function drawer(className = "editor-scroll") {
  const scroller = document.createElement("div");
  scroller.className = className;
  const dom = document.createElement("div");
  scroller.append(dom);
  document.body.append(scroller);
  // No plugin state: the drawer reads and finds nothing to change.
  const view = standIn<EditorView>({ dom, isDestroyed: false, state: {} });
  return { view, scroller };
}

beforeEach(() => {
  queued = [];
  reads.count = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queued.push(cb);
    return queued.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("the lazy blocks' drawer in the page's frame", () => {
  it("reads in its owner's one frame, which a pinch's session holds back to its end", () => {
    const { view, scroller } = drawer();
    const stop = ownScroller(scroller, { blocks: () => view.dom });
    const d = new LazyBlocksDrawer(view);
    frame();
    reads.count = 0;
    const end = ownerOf(scroller)!.begin();
    scroller.dispatchEvent(new Event("scroll"));
    frame();
    expect(reads.count).toBe(0);
    end();
    frame();
    expect(reads.count).toBe(1);
    d.destroy();
    stop();
  });

  it("reads its editor's click before any of the frame's jobs measure", () => {
    const { view, scroller } = drawer();
    const stop = ownScroller(scroller, { blocks: () => view.dom });
    const d = new LazyBlocksDrawer(view);
    frame();
    reads.count = 0;
    // Another view's job, asked for before the drawer's.
    let seen = -1;
    ownerOf(scroller)!.ask(() => {
      seen = reads.count;
    });
    scroller.dispatchEvent(new Event("scroll"));
    frame();
    expect(seen).toBe(1);
    d.destroy();
    stop();
  });

  it("is read once in a frame however often asked", () => {
    const { view, scroller } = drawer();
    const stop = ownScroller(scroller, { blocks: () => view.dom });
    const d = new LazyBlocksDrawer(view);
    frame();
    reads.count = 0;
    scroller.dispatchEvent(new Event("scroll"));
    d.update();
    scroller.dispatchEvent(new Event("scroll"));
    frame();
    expect(reads.count).toBe(1);
    d.destroy();
    stop();
  });
});

describe("the drawer's width", () => {
  it("is heard with the owners' one observer, not one of its own", () => {
    let made = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor() {
          made++;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const a = drawer();
    const b = drawer();
    const stops = [a, b].map(({ view, scroller }) =>
      ownScroller(scroller, { blocks: () => view.dom }),
    );
    const drawers = [a, b].map(({ view }) => new LazyBlocksDrawer(view));
    expect(made).toBeLessThanOrEqual(1);
    for (const d of drawers) d.destroy();
    for (const stop of stops) stop();
  });
});

describe("the drawer's walk of an editor's children", () => {
  it("walks them once a state: scrolling frames that change nothing walk none again", async () => {
    const { blocksOf } = await import("./lazy-blocks-drawer");
    const { closeViews, openView } = await import("../editor-view-kit");
    const { view } = await openView("one\n\ntwo\n\nthree");
    const first = blocksOf(view);
    // Frame after frame of the same state: the same walk.
    for (let i = 0; i < 5; i++) expect(blocksOf(view)).toBe(first);
    // A transaction draws the children anew: walked again, once.
    view.dispatch(view.state.tr.insertText("x", 1));
    const next = blocksOf(view);
    expect(next).not.toBe(first);
    expect(blocksOf(view)).toBe(next);
    // New node views draw new children for the same state: walked again.
    view.setProps({
      nodeViews: {
        ...view.props.nodeViews,
        paragraph: () => {
          const dom = document.createElement("p");
          return { dom, contentDOM: dom };
        },
      },
    });
    expect(blocksOf(view)).not.toBe(next);
    await closeViews();
  });
});

describe("the drawer in Source and Preview's preview", () => {
  it("follows the preview's own scrolling, not the column inside it", () => {
    const pane = document.createElement("div");
    pane.className = "split-preview";
    const column = document.createElement("div");
    const dom = document.createElement("div");
    column.append(dom);
    pane.append(column);
    const view = standIn<EditorView>({ dom, isDestroyed: false, state: {} });
    const d = new LazyBlocksDrawer(view);
    frame();
    reads.count = 0;
    pane.dispatchEvent(new Event("scroll"));
    frame();
    expect(reads.count).toBe(1);
    d.destroy();
  });
});
