// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { changeAll } from "./owner-changes";
import {
  ownerOf,
  ownScroller,
  watchSize,
  type ScrollOwner,
} from "./scroll-owner";
import { standIn } from "../../utils/stand-in";

// Glides run here (jsdom reads as motion switched off).
vi.mock("../motion/motion", async (original) => ({
  ...(await original<typeof import("../motion/motion")>()),
  motionAllowed: () => true,
  duration: () => 200,
}));

/** A page laid out by hand: blocks of `heights` stacked in a scroller
 *  500 px tall at the viewport's top; every write counted. */
function page(heights: number[], top = 0, shown = true) {
  const scroller = document.createElement("div");
  const blocks = document.createElement("div");
  scroller.append(blocks);
  document.body.append(scroller);
  const state = { heights, top, writes: 0, shown };
  const total = () => state.heights.reduce((a, b) => a + b, 0);
  Object.defineProperty(scroller, "scrollTop", {
    get: () => state.top,
    set: (v: number) => {
      state.writes++;
      state.top = Math.max(0, Math.min(v, total() - 500));
    },
  });
  Object.defineProperties(scroller, {
    scrollHeight: { get: () => total() },
    clientHeight: { get: () => (state.shown ? 500 : 0) },
  });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 500, height: 500 }) as DOMRect;
  const els = heights.map((_, i) => {
    const el = document.createElement("p");
    el.getBoundingClientRect = () => {
      const y = state.heights.slice(0, i).reduce((a, b) => a + b, 0);
      const h = state.heights[i];
      return {
        top: y - state.top,
        bottom: y + h - state.top,
        height: h,
        width: 100,
      } as DOMRect;
    };
    blocks.append(el);
    return el;
  });
  const stop = ownScroller(scroller, { blocks: () => blocks });
  const owner = ownerOf(scroller)!;
  /** The reader scrolls to `to`: heard as the engine reports it. */
  const scrollTo = (to: number) => {
    state.top = to;
    scroller.dispatchEvent(new Event("scroll"));
  };
  return { scroller, blocks, els, state, owner, stop, scrollTo };
}

/** The focus put in block `i` (an editor's caret there), at its top. */
function focusIn(p: ReturnType<typeof page>, i: number) {
  const input = p.els[i]!.appendChild(document.createElement("input"));
  input.getBoundingClientRect = () =>
    ({ top: i * 100 - p.state.top, height: 20 }) as DOMRect;
  input.focus();
}

/** Where block `i` is drawn, from the scroller's top. */
const topOf = (p: ReturnType<typeof page>, i: number) =>
  p.els[i].getBoundingClientRect().top;

// The owners' one observer is made on first use and kept: its callback is
// what a round of layout calls.
const rounds: ResizeObserverCallback[] = [];
function fakeObserver() {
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
}
const round = (...targets: Element[]) =>
  rounds.at(-1)!(
    targets.map((target) => standIn<ResizeObserverEntry>({ target })),
    {} as ResizeObserver,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("a whole-page change", () => {
  it("holds the block being read with one write, whatever grew above it", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    const read = topOf(p, 10);
    p.state.writes = 0;
    p.owner.change("draw", () => (p.state.heights[3] = 400));
    expect(topOf(p, 10)).toBe(read);
    expect(p.state.writes).toBe(1);
  });

  it("joins a change inside another: still one write", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    p.state.writes = 0;
    p.owner.change("zoom", () => {
      p.state.heights[2] = 300;
      p.owner.change("margin", () => (p.state.heights[4] = 300));
    });
    expect(p.state.writes).toBe(1);
    expect(topOf(p, 10)).toBe(0);
  });

  it("holds the first block wholly on screen, not the one the top edge cuts", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(1050); // half of block 10 above the top
    p.owner.change("zoom", () => {
      p.state.heights = p.state.heights.map((h) => h * 2);
    });
    expect(topOf(p, 11)).toBe(50);
  });

  it("keeps a block taller than the screen at the share of it being read", () => {
    const p = page([100, 2000, ...Array(10).fill(100)]);
    p.scrollTo(600); // a quarter into block 1
    p.owner.change("zoom", () => {
      p.state.heights = p.state.heights.map((h) => h * 2);
    });
    expect(topOf(p, 1)).toBe(-1000);
  });

  it("writes nothing while the page is pulled past an end", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    p.scroller.setAttribute("data-stretched", "");
    p.stop();
    ownScroller(p.scroller, {
      blocks: () => p.blocks,
      stretched: () => p.scroller.hasAttribute("data-stretched"),
    });
    p.state.writes = 0;
    ownerOf(p.scroller)!.change("draw", () => (p.state.heights[0] = 500));
    expect(p.state.writes).toBe(0);
  });

  it("holds several panes zoomed together, each written once", () => {
    const a = page(Array(20).fill(100));
    const b = page(Array(20).fill(100));
    a.scrollTo(1000);
    b.scrollTo(500);
    a.state.writes = b.state.writes = 0;
    changeAll([a.owner, b.owner] as ScrollOwner[], "zoom", () => {
      a.state.heights = a.state.heights.map((h) => h * 1.5);
      b.state.heights = b.state.heights.map((h) => h * 1.5);
    });
    expect([a.state.writes, b.state.writes]).toEqual([1, 1]);
    expect(topOf(a, 10)).toBe(0);
    expect(topOf(b, 5)).toBe(0);
  });
});

describe("a session (a pinch laid out live)", () => {
  it("keeps drawing asked for meanwhile until the frame after its end", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      frames.push(cb),
    );
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    const read = topOf(p, 10);
    const end = p.owner.begin();
    const drawn = vi.fn(() => (p.state.heights[3] = 400));
    p.owner.change("draw", drawn);
    // A zoom inside it still runs: it is the session's own.
    const zoomed = vi.fn();
    p.owner.change("zoom", zoomed);
    expect(zoomed).toHaveBeenCalledOnce();
    expect(drawn).not.toHaveBeenCalled();
    end();
    expect(drawn).not.toHaveBeenCalled();
    p.state.writes = 0;
    for (const frame of frames.splice(0)) frame(0);
    expect(drawn).toHaveBeenCalledOnce();
    expect(topOf(p, 10)).toBe(read);
    expect(p.state.writes).toBe(1);
  });
});

describe("the page's frame of drawing", () => {
  it("waits a frame after a change made before it: one write a frame", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      frames.push(cb),
    );
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    const read = topOf(p, 10);
    const end = p.owner.begin();
    p.owner.ask(() => () => (p.state.heights[2] = 300));
    end();
    // A pinch landing as it ends, before the frame.
    p.owner.change("zoom", () => (p.state.heights[4] = 300));
    p.state.writes = 0;
    for (const frame of frames.splice(0)) frame(0);
    expect(p.state.writes).toBe(0);
    for (const frame of frames.splice(0)) frame(0);
    expect(p.state.writes).toBe(1);
    expect(topOf(p, 10)).toBe(read);
  });

  it("lands a session in the frame, its waiting drawing in the next", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      frames.push(cb),
    );
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    const read = topOf(p, 10);
    const end = p.owner.begin();
    p.owner.ask(() => () => (p.state.heights[2] = 300));
    const landed = vi.fn(() => (p.state.heights[4] = 300));
    end({ mutate: landed });
    expect(landed).not.toHaveBeenCalled();
    p.state.writes = 0;
    for (const frame of frames.splice(0)) frame(0);
    expect(landed).toHaveBeenCalledOnce();
    expect(p.state.writes).toBe(1);
    for (const frame of frames.splice(0)) frame(0);
    expect(p.state.writes).toBe(2);
    expect(topOf(p, 10)).toBe(read);
  });
});

describe("a glide to a place", () => {
  it("lands where its target is, though blocks drawn on the way moved it", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      frames.push(cb),
    );
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const p = page(Array(40).fill(100));
    p.owner.goTo(() => p.els[30].getBoundingClientRect(), "top", {
      glide: "--dur-sheet",
    });
    let now = 0;
    const tick = () => {
      for (const frame of frames.splice(0)) frame((now += 50));
    };
    tick();
    tick();
    // A block above it drawn at its real height, mid-glide.
    p.state.heights[5] = 500;
    while (frames.length) tick();
    expect(topOf(p, 30)).toBe(0);
  });
});

describe("a box that changes size by itself", () => {
  it("holds what is read as a picture above loads, and never twice for one change", () => {
    fakeObserver();
    const p = page(Array(20).fill(100));
    const picture = p.els[2];
    watchSize(picture);
    p.scrollTo(1000);
    p.state.heights[2] = 340;
    p.state.writes = 0;
    round(picture);
    expect(topOf(p, 10)).toBe(0);
    // WKWebView reports a box grown by the zoom once more after the zoom
    // held the page: the owner's position is absolute, nothing is left.
    round(picture);
    round(picture);
    expect(p.state.writes).toBe(1);
    expect(topOf(p, 10)).toBe(0);
  });

  it("lets the page move with a hand resizing a picture", () => {
    fakeObserver();
    const p = page(Array(20).fill(100));
    watchSize(p.els[2], { byHand: () => true });
    p.scrollTo(1000);
    p.state.heights[2] = 340;
    round(p.els[2]);
    expect(topOf(p, 10)).toBe(240);
  });

  it("tells what derives from a size before the page is held", () => {
    fakeObserver();
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    const order: string[] = [];
    watchSize(p.scroller, {
      rewraps: true,
      resized: () => {
        order.push("type");
        p.state.heights[0] = 300;
      },
    });
    round(p.scroller);
    expect(order).toEqual(["type"]);
    expect(topOf(p, 10)).toBe(0);
  });
});

describe("a scroll heard where the page already was", () => {
  it("is no reader's: a narrower page still holds the block being read", () => {
    fakeObserver();
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    // Rewrapped taller above; the engine reports a scroll at the same
    // position before the resize round.
    p.state.heights[3] = 340;
    p.scroller.dispatchEvent(new Event("scroll"));
    watchSize(p.scroller, { rewraps: true });
    round(p.scroller);
    expect(topOf(p, 10)).toBe(0);
  });
});

describe("shown again", () => {
  it("puts the reading place back after a hidden scroller was reset", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    p.state.shown = false;
    p.scrollTo(0); // WebKit resets a display: none scroller
    p.state.heights = p.state.heights.map((h) => h * 2); // zoomed meanwhile
    p.state.shown = true;
    p.owner.restore();
    expect(topOf(p, 10)).toBe(0);
  });
});

describe("the engine's own scroll as an editor takes the focus", () => {
  it("is taken back until the reader's next input", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(1000);
    focusIn(p, 15);
    p.owner.guard(() => (p.state.top = 1500));
    expect(p.scroller.scrollTop).toBe(1000);
    // A frame later, as WebKit does.
    p.scrollTo(1400);
    expect(p.scroller.scrollTop).toBe(1000);
    window.dispatchEvent(new KeyboardEvent("keydown"));
    p.scrollTo(1400);
    expect(p.scroller.scrollTop).toBe(1400);
  });
});

describe("a guard taken before the scroll was heard", () => {
  it("holds the place it guards, not the one last heard, through a resize", () => {
    fakeObserver();
    const p = page(Array(20).fill(100));
    watchSize(p.scroller, { rewraps: true });
    // Moved by script; its scroll event not heard yet (a window coming
    // back, the reader's place kept while away).
    p.state.top = 600;
    p.owner.guard(() => {}, 600);
    round(p.scroller);
    expect(p.scroller.scrollTop).toBe(600);
  });
});

describe("its own writes", () => {
  it("are known by why they were made", () => {
    const p = page(Array(20).fill(100));
    p.owner.moveTo(700, undefined, "link");
    expect(p.owner.ownScroll("link")).toBe(true);
    expect(p.owner.ownScroll("move")).toBe(false);
    p.scrollTo(800);
    expect(p.owner.ownScroll()).toBe(false);
  });
});

/** Frames run by hand, 16 ms apart. */
function frames() {
  const queue: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    queue.push(cb),
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
  let now = 0;
  return () => {
    for (const frame of queue.splice(0)) frame((now += 16));
    return queue.length > 0;
  };
}

describe("a glide to a box measured once", () => {
  it("goes as far as the box was past the edge, not that again each frame", () => {
    const tick = frames();
    const p = page(Array(40).fill(100));
    // The caret's line, 120 px below the bottom (ProseMirror's follow).
    p.owner.goTo({ top: 600, bottom: 620 }, "nearest", {
      glide: "--dur-fast",
    });
    while (tick());
    expect(p.scroller.scrollTop).toBe(120);
  });
});

describe("a size change during a glide", () => {
  it("holds where the glide has got to, not where it started", () => {
    fakeObserver();
    const tick = frames();
    const p = page(Array(40).fill(100));
    const picture = p.els[39];
    watchSize(picture);
    p.scrollTo(200);
    p.owner.goTo(() => p.els[25].getBoundingClientRect(), "top", {
      glide: "--dur-sheet",
    });
    tick();
    tick();
    const at = p.scroller.scrollTop;
    expect(at).toBeGreaterThan(200);
    p.state.heights[39] = 300;
    round(picture);
    expect(p.scroller.scrollTop).toBe(at);
    while (tick());
    expect(topOf(p, 25)).toBe(0);
  });
});

describe("a picture resized by hand", () => {
  it("leaves the page where the hand took it for the next hold", () => {
    fakeObserver();
    const p = page(Array(20).fill(100));
    watchSize(p.els[2], { byHand: () => true });
    watchSize(p.els[15]);
    p.scrollTo(1000);
    p.state.heights[2] = 340;
    round(p.els[2]);
    const read = topOf(p, 10);
    // Another box below changes size meanwhile: nothing above moved.
    p.state.heights[15] = 200;
    round(p.els[15]);
    expect(topOf(p, 10)).toBe(read);
  });
});

describe("a guard and a move made right after it", () => {
  it("still takes back the engine's late reveal, at the moved place", () => {
    const p = page(Array(20).fill(100));
    focusIn(p, 15);
    p.owner.guard(() => {});
    p.owner.moveTo(600);
    p.scrollTo(1400);
    expect(p.scroller.scrollTop).toBe(600);
  });
});

describe("a scroll made while guarded that reveals nothing", () => {
  it("is someone's own: kept, and the guard ends", () => {
    const p = page(Array(20).fill(100));
    // The focus at the top, in sight where the page is.
    focusIn(p, 1);
    p.owner.guard(() => {});
    // Moved by an assistive tool (or a test's driver) far from the focus.
    p.scrollTo(1200);
    expect(p.scroller.scrollTop).toBe(1200);
    p.scrollTo(1300);
    expect(p.scroller.scrollTop).toBe(1300);
  });

  it("is kept where the focus is not in the page (a phone that kept its keyboard down)", () => {
    const p = page(Array(20).fill(100));
    p.owner.guard(() => {});
    p.scrollTo(1200);
    expect(p.scroller.scrollTop).toBe(1200);
  });

  it("is taken back all the same as a window comes back", () => {
    const p = page(Array(20).fill(100));
    p.scrollTo(600);
    p.owner.guard(() => {}, 600, true);
    p.scrollTo(1200);
    expect(p.scroller.scrollTop).toBe(600);
  });

  it("takes back one that brings the focus into sight", () => {
    const p = page(Array(20).fill(100));
    focusIn(p, 15);
    p.owner.guard(() => {});
    p.scrollTo(1200);
    expect(p.scroller.scrollTop).toBe(0);
  });
});

describe("a change asked for twice in a session", () => {
  it("runs once at its end", () => {
    const tick = frames();
    const p = page(Array(20).fill(100));
    const end = p.owner.begin();
    const drawn = vi.fn();
    p.owner.change("draw", drawn);
    p.owner.change("draw", drawn);
    end();
    tick();
    expect(drawn).toHaveBeenCalledOnce();
  });
});

describe("the page at rest", () => {
  it("runs what waits for it once nothing has moved for a while", () => {
    vi.useFakeTimers();
    const tick = frames();
    const p = page(Array(20).fill(100));
    const job = vi.fn(() => null);
    p.scrollTo(100);
    p.owner.atRest(job);
    vi.advanceTimersByTime(150);
    p.scrollTo(200);
    expect(p.owner.moving()).toBe(true);
    vi.advanceTimersByTime(150);
    tick();
    expect(job).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    tick();
    expect(job).toHaveBeenCalledOnce();
    expect(p.owner.moving()).toBe(false);
    vi.useRealTimers();
  });
});
