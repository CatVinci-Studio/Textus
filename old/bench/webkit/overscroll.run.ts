import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause, type WebKitHost } from "./host";
import { record } from "./report";

// A trackpad swipe past either end of a document, in the macOS app's own
// WebKit: the page stretches as the finger pulls (elastic-overscroll.ts)
// and, once the swipe and its momentum are over, springs back and comes to
// rest exactly at that end, with nothing left stretched.
//   npx playwright test -c playwright.bench.config.ts --project=webkit-host overscroll

const markdown = [
  "# Pulled past the end",
  ...Array.from({ length: 300 }, (_, i) => `Line ${i} of the page.`),
].join("\n\n");

/** The page's scroll box and what the stretch is drawn on, as now. */
function state() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  const box = scroller.getBoundingClientRect();
  const moved = [...scroller.querySelectorAll<HTMLElement>("*")].find(
    (el) => el.style.translate && el.style.translate !== "none",
  );
  return {
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
    top: scroller.scrollTop,
    bottom: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
    stretched: scroller.hasAttribute("data-stretched"),
    translate: moved?.style.translate ?? "",
  };
}

/** A swipe of `steps` finger steps of `dy`, then its momentum dying away,
 *  as macOS sends them; the most the page was seen stretched. */
async function swipe(host: WebKitHost, dy: number, steps = 12) {
  const { x, y } = await host.evaluate(state);
  let seen = false;
  const look = async () => {
    seen ||= (await host.evaluate(state)).stretched;
  };
  await host.wheel({ x, y, dy, phase: "began" });
  for (let i = 0; i < steps; i++) {
    await host.wheel({ x, y, dy, phase: "changed" });
    await pause(16);
    if (i % 4 === 3) await look();
  }
  await host.wheel({ x, y, dy: 0, phase: "ended" });
  let step = dy;
  await host.wheel({ x, y, dy: step, momentum: "begin" });
  for (let i = 0; i < 20 && Math.abs(step) > 0.5; i++) {
    step *= 0.8;
    await host.wheel({ x, y, dy: step, momentum: "continue" });
    await pause(16);
  }
  await host.wheel({ x, y, dy: 0, momentum: "end" });
  return seen;
}

test("a swipe past either end springs back and rests at that end", async () => {
  const host = await openApp();
  try {
    await openDocument(host, "/runner/overscroll.md", markdown);
    // Past the top (a negative step scrolls up).
    await host.evaluate(() => {
      document.querySelector<HTMLElement>(
        '[data-active-tab="true"] .editor-scroll',
      )!.scrollTop = 0;
    });
    await settled(host);
    const pulledTop = await swipe(host, -10);
    await pause(1500);
    await settled(host);
    const atTop = await host.evaluate(state);
    // Past the bottom.
    await host.evaluate(() => {
      const s = document.querySelector<HTMLElement>(
        '[data-active-tab="true"] .editor-scroll',
      )!;
      s.scrollTop = s.scrollHeight;
    });
    await settled(host);
    const pulledBottom = await swipe(host, 10);
    await pause(1500);
    await settled(host);
    const atBottom = await host.evaluate(state);
    const result = { pulledTop, atTop, pulledBottom, atBottom };
    record("overscroll", result);
    const why = JSON.stringify(result);
    expect(pulledTop || pulledBottom, why).toBe(true);
    for (const end of [atTop, atBottom]) {
      expect(end.stretched, why).toBe(false);
      expect(end.translate, why).toBe("");
    }
    expect(atTop.top, why).toBe(0);
    expect(atBottom.bottom, why).toBeLessThanOrEqual(1);
  } finally {
    await host.close();
  }
});
