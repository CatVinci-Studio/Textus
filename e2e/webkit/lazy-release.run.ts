import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause } from "./host";
import { record } from "./report";
import { mixedMillion } from "../perf/mixed-doc";

// Blocks let go far from the screen (src/editor/lazy) become placeholders
// of the room they took: the blocks either side of a run let go keep their
// distance, so nothing below moves and the page keeps its height. Measured
// in the macOS app's WebKit over a long mixed document (lists, quotes,
// tables, formulas: margins that fold through their children).
//   npx playwright test -c playwright.webkit-host.config.ts lazy-release

test("blocks let go keep the room they took", async () => {
  const host = await openApp({ width: 1200, height: 800 });
  try {
    const doc = mixedMillion(700_000);
    await openDocument(host, "/runner/lazy-release.md", doc.markdown);
    // Every frame, where each block's neighbours are; a block swapped for
    // a placeholder is judged by the gap its neighbours had the frame
    // before.
    await host.evaluate(() => {
      const pm = document.querySelector<HTMLElement>(
        '[data-active-tab="true"] .ProseMirror',
      )!;
      const w = window as unknown as {
        __boxes: Map<Element, [number, number]>;
        __moved: number[];
      };
      w.__boxes = new Map();
      w.__moved = [];
      const look = () => {
        w.__boxes.clear();
        for (const el of Array.from(pm.children)) {
          const box = el.getBoundingClientRect();
          w.__boxes.set(el, [box.top, box.bottom]);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
      // After a release: two blocks that stayed, with placeholders new
      // between them, are as far apart as they were.
      new MutationObserver(() => {
        let last: Element | null = null;
        let between = false;
        for (const el of Array.from(pm.children)) {
          const was = w.__boxes.get(el);
          if (!was) {
            between ||= el.classList.contains("lazy-block");
            continue;
          }
          if (last && between && el.getBoundingClientRect().height) {
            const then = was[0] - w.__boxes.get(last)![1];
            const now =
              el.getBoundingClientRect().top -
              last.getBoundingClientRect().bottom;
            w.__moved.push(Math.round((now - then) * 10) / 10);
          }
          if (el.getBoundingClientRect().height) last = el;
          between = false;
        }
      }).observe(pm, { childList: true });
    });
    const scroll = (share: number) =>
      host.evaluate((share) => {
        const el = document.querySelector<HTMLElement>(
          '[data-active-tab="true"] .editor-scroll',
        )!;
        el.scrollTop = (el.scrollHeight - el.clientHeight) * share;
      }, share);
    for (const share of [0.3, 0.6, 0.1, 0.8, 0.4, 0.9, 0.2, 0.5, 0.7]) {
      await scroll(share);
      await pause(400);
      await settled(host);
    }
    const moved = await host.evaluate(
      () => (window as unknown as { __moved: number[] }).__moved,
    );
    const worst = Math.max(0, ...moved.map(Math.abs));
    record("lazy release", { released: moved.length, worst });
    expect(moved.length).toBeGreaterThan(0);
    expect(worst).toBeLessThan(1);
  } finally {
    await host.close();
  }
});
