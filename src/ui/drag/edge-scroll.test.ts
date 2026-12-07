import { afterEach, describe, expect, it, vi } from "vitest";

// A document's page and its scroll owner, as owners.ts finds them.
const owned = vi.hoisted(() => ({
  scroller: null as unknown,
  moveBy: (by: number) => void by,
}));
vi.mock("../scroll/owners", () => ({
  ownerOf: (el: unknown) => (el && el === owned.scroller ? owned : null),
}));

import { edgeScroll, edgeStep } from "./edge-scroll";

describe("edgeStep", () => {
  it("leaves a pointer well inside the scroller alone", () => {
    expect(edgeStep(300, 100, 700)).toBe(0);
  });
  it("scrolls down near and past the bottom, faster the further", () => {
    const near = edgeStep(690, 100, 700);
    const past = edgeStep(760, 100, 700);
    expect(near).toBeGreaterThan(0);
    expect(past).toBeGreaterThan(near);
  });
  it("scrolls up near and past the top as fast as down", () => {
    expect(edgeStep(110, 100, 700)).toBe(-edgeStep(690, 100, 700));
    expect(edgeStep(40, 100, 700)).toBeLessThan(edgeStep(110, 100, 700));
  });
  it("never goes faster than its cap", () => {
    expect(edgeStep(5000, 100, 700)).toBe(40);
    expect(edgeStep(-5000, 100, 700)).toBe(-40);
  });
});

describe("edgeScroll", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Runs the scroll with the pointer past the bottom for `ms`, frames
   *  every `every` ms; `native` is what the web view adds each frame. */
  function scrolled(every: number, ms: number, topUp = false, native = 0) {
    const el = {
      scrollTop: 0,
      getBoundingClientRect: () => ({ top: 100, bottom: 700 }) as DOMRect,
    } as HTMLElement;
    let queued: ((now: number) => void) | null = null;
    vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => {
      queued = run;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const edge = edgeScroll(
      () => el,
      () => {},
      { topUp },
    );
    edge.at(5000);
    for (let now = every; now <= ms; now += every) {
      el.scrollTop += native;
      const run = queued!;
      queued = null;
      run(now);
    }
    return el.scrollTop;
  }

  it("goes as far in a second at 120 Hz as at 60 Hz", () => {
    const at60 = scrolled(1000 / 60, 1000);
    expect(at60).toBeGreaterThan(2000);
    expect(Math.abs(scrolled(1000 / 120, 1000) - at60)).toBeLessThanOrEqual(40);
  });

  it("counts what the web view scrolled by itself, with topUp", () => {
    expect(scrolled(1000 / 60, 1000, true, 25)).toBeCloseTo(
      scrolled(1000 / 60, 1000),
      -2,
    );
    expect(scrolled(1000 / 60, 1000, false, 25)).toBeGreaterThan(
      scrolled(1000 / 60, 1000) + 1000,
    );
  });

  it("scrolls sideways at a scroller's left and right edges with axis x", () => {
    const el = {
      scrollTop: 0,
      scrollLeft: 0,
      getBoundingClientRect: () =>
        ({ top: 0, bottom: 2000, left: 100, right: 700 }) as DOMRect,
    } as HTMLElement;
    let queued: ((now: number) => void) | null = null;
    vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => {
      queued = run;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const edge = edgeScroll(
      () => el,
      () => {},
      { axis: "x" },
    );
    edge.at(698);
    for (let now = 16; now <= 160; now += 16) queued!(now);
    expect(el.scrollLeft).toBeGreaterThan(0);
    expect(el.scrollTop).toBe(0);
  });
});

describe("edgeScroll on a document's page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("moves it through its scroll owner, never by writing it", () => {
    let top = 0;
    const el = {
      get scrollTop() {
        return top;
      },
      set scrollTop(_v: number) {
        throw new Error("written past its owner");
      },
      getBoundingClientRect: () => ({ top: 100, bottom: 700 }) as DOMRect,
    } as HTMLElement;
    owned.scroller = el;
    const moveBy = vi.spyOn(owned, "moveBy").mockImplementation((by) => {
      top += by;
    });
    let queued: ((now: number) => void) | null = null;
    vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => {
      queued = run;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    edgeScroll(
      () => el,
      () => {},
    ).at(5000);
    for (let now = 16; now < 200; now += 16) queued!(now);
    expect(moveBy).toHaveBeenCalled();
    expect(top).toBeGreaterThan(0);
    owned.scroller = null;
  });
});
