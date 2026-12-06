// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { ownScroller } from "../../../engine/scroll/scroll-owner";
import { revealIn } from "./useQuickAskReveal";

const MARGIN = 12;

/** A scroller showing 0-600 on screen, scrolled to 1000 of a long page;
 *  the page scrolled by how far it moves. */
function scroller() {
  const el = document.createElement("div");
  document.body.append(el);
  let top = 1000;
  Object.defineProperties(el, {
    scrollTop: {
      get: () => top,
      set: (v: number) => (top = v),
    },
    scrollHeight: { get: () => 10_000 },
    clientHeight: { get: () => 600 },
  });
  el.getBoundingClientRect = () =>
    ({ top: 0, bottom: 600, height: 600 }) as DOMRect;
  const stop = ownScroller(el, { blocks: () => null });
  return { el, moved: () => top - 1000, stop };
}

afterEach(() => document.body.replaceChildren());

describe("the Quick Ask panel brought into view", () => {
  const cases: [string, { top: number; bottom: number }, number][] = [
    ["leaves a panel that already fits alone", { top: 100, bottom: 300 }, 0],
    // Opened on the last line: the panel runs 40px past the fold.
    [
      "scrolls down just enough to clear its bottom",
      { top: 480, bottom: 640 },
      52,
    ],
    // The same panel, 30px taller now that the accept/reject bar appeared.
    ["follows it as it grows a pending bar", { top: 440, bottom: 610 }, 22],
    ["scrolls up for a panel above the view", { top: -40, bottom: 120 }, -52],
    // The composer and the accept/reject bar are down there.
    [
      "shows the bottom of one taller than the view",
      { top: -100, bottom: 700 },
      112,
    ],
  ];
  for (const [name, panel, moved] of cases)
    it(name, () => {
      const page = scroller();
      revealIn(page.el, panel, 600, MARGIN);
      expect(page.moved()).toBe(moved);
      page.stop();
    });

  it("keeps it clear of the dock over the page's foot", () => {
    const page = scroller();
    revealIn(page.el, { top: 400, bottom: 480 }, 450, MARGIN);
    expect(page.moved()).toBe(42);
    page.stop();
  });
});
