import { expect, test, type Page } from "@playwright/test";
import { nextFrame, openApp, pasteMarkdown, settled } from "../../e2e/helpers";
import { jumpWhile, longDoc } from "../../e2e/long-doc";

// The heavy views' stopwatch checks (e2e/heavy-views.spec.ts has the
// rest): over hundreds of formulas or a very long document, a loaded
// runner can't hold them to the pixel.

/** Where each block of the document, and each view in it, sits from the
 *  document's top, and how big it is. */
const layout = (page: Page, mark = false) =>
  page.evaluate((mark) => {
    const root = document.querySelector(".ProseMirror")!;
    const { top, left } = root.getBoundingClientRect();
    const at = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.top - top, r.left - left, r.width, r.height].map(
        (n) => Math.round(n * 100) / 100,
      );
    };
    return {
      height: root.getBoundingClientRect().height,
      // The blocks shown; a diagram's source hides behind its drawing.
      blocks: [...root.children]
        .filter((el) => getComputedStyle(el).display !== "none")
        .map(at),
      views: [
        ...root.querySelectorAll(
          ".math-inline-rendered, .math-block-rendered, .mermaid-preview, .raw-html-rendered",
        ),
      ].map((el, i) => {
        // Known again by a mark set the first time: one in a block made a
        // placeholder is gone from the page.
        const view = el as HTMLElement;
        if (mark) view.dataset.seen = String(i);
        return {
          key: view.dataset.seen,
          drawn: !el.hasAttribute("data-draw-pending"),
          at: at(el),
        };
      }),
    };
  }, mark);

test("formulas far from the screen are let go where they were drawn, and drawn again as they come back @perf", async ({
  page,
}) => {
  // Hundreds of formulas drawn and let go: minutes on a slow runner.
  test.setTimeout(120_000);
  // A window tall enough for all of them to be drawn first.
  await page.setViewportSize({ width: 1000, height: 12000 });
  await openApp(page, { settings: { menuBarShown: false } });
  const blocks = Array.from(
    { length: 150 },
    (_, i) =>
      `第 ${i} 段 $x^${i}$ 与 $\\frac{a}{b_{${i}}}$ 在行中\n\n$$\n\\frac{a_{${i}}}{b} + \\sqrt{c}\n$$` +
      (i % 25 === 0
        ? `\n\n长的公式 $${Array.from({ length: 40 }, (_, k) => `a_{${k}}`).join(" + ")}$ 折到下一行` +
          `\n\n<div align="center"><b>${i}</b></div>\n\n\`\`\`mermaid\ngraph LR\n  A${i} --> B${i}\n\`\`\``
        : ""),
  );
  await pasteMarkdown(page, blocks.join("\n\n"));
  const katex = page.locator(".ProseMirror .math-block-rendered .katex");
  const scroller = page.locator(".editor-scroll").first();
  await scroller.evaluate((s) => s.scrollTo(0, 0));
  await expect(katex.first()).toBeVisible();
  // The first diagram drawn in its source's place before anything is measured.
  await expect(
    page.locator(".ProseMirror .mermaid-block svg").first(),
  ).toBeVisible();
  await settled(page);
  const drawn = await layout(page, true);
  expect(drawn.views.every((v) => v.drawn)).toBe(true);
  await page.setViewportSize({ width: 1000, height: 700 });
  // Read to the end: those at the top go, the page doesn't move.
  const height = await scroller.evaluate((s) => s.scrollHeight);
  await scroller.hover();
  for (let y = 0; y <= height; y += 600) {
    // The wheel, as a reader scrolls: WebKit on Linux runs no frame for a
    // script's scroll alone.
    await page.mouse.wheel(0, 600);
    // A frame a step.
    await nextFrame(page);
  }
  await expect.poll(() => katex.count()).toBeLessThan(100);
  const first = page.locator(".ProseMirror .math-block-rendered").first();
  await expect(first).toHaveAttribute("data-draw-pending", "");
  await settled(page);
  // Each view let go holds the place it was drawn in, and every block
  // stays where it was, to half a pixel, a block made a placeholder too.
  const letGo = await layout(page);
  const moved: string[] = [];
  const near = (a: number[], b: number[]) =>
    a.every((n, i) => Math.abs(n - b[i]!) < 0.5);
  // Where each starts (a placeholder's height holds its margins too).
  drawn.blocks.forEach((at, i) => {
    // An empty one (a formula's hidden source) has no place of its own.
    if (at[3] && !near(at.slice(0, 3), letGo.blocks[i]!))
      moved.push(`block ${i}: ${at} -> ${letGo.blocks[i]}`);
  });
  const after = new Map(
    letGo.views.filter((view) => view.key).map((view) => [view.key, view]),
  );
  drawn.views.forEach((view, i) => {
    const now = after.get(view.key);
    // Where it sits in its line and how wide: how tall its line is, the
    // blocks say (a fraction reaches past the formula's own box).
    if (
      now &&
      view.drawn &&
      !now.drawn &&
      !near([view.at[1]!, view.at[2]!], [now.at[1]!, now.at[2]!])
    )
      moved.push(`view ${i}: ${view.at} -> ${now.at}`);
  });
  // Let go: waiting to be drawn, or gone with a block made a placeholder.
  const stillDrawn = letGo.views.filter((v) => v.drawn).length;
  expect(drawn.views.length - stillDrawn).toBeGreaterThan(20);
  expect(moved.slice(0, 20)).toEqual([]);
  expect(Math.abs(letGo.height - drawn.height)).toBeLessThan(0.5);
  await scroller.evaluate((s) => s.scrollTo(0, 0));
  await expect(first.locator(".katex")).toBeVisible();
});

test("a long document read upward through blocks out of sight: what is on screen stays still, and at rest nothing is redrawn @perf", async ({
  page,
}) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1000, height: 700 });
  await openApp(page, { settings: { menuBarShown: false } });
  await pasteMarkdown(page, longDoc("末尾"));
  // Away from the editor: a suggestion at the caret would come and go.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const scroller = page.locator(".editor-scroll").first();
  await expect(
    page.locator(".ProseMirror > .lazy-block").first(),
  ).toBeAttached();
  await scroller.evaluate((s) => s.scrollTo(0, s.scrollHeight));
  await settled(page);
  // KaTeX's fonts in: their loading moves formulas once, not this.
  await page.evaluate(() => document.fonts.ready);
  // Up a screen and a half at a time, faster than blocks are drawn ahead.
  const moves: number[] = [];
  for (let step = 0; step < 12; step++) {
    const moved = await jumpWhile(page, 1000);
    if (moved !== null) moves.push(moved);
  }
  // Most steps land a paragraph to follow (not a formula or a heading).
  expect(moves.length).toBeGreaterThan(6);
  expect(moves.filter((moved) => Math.abs(moved) >= 0.5)).toEqual([]);
  // At rest, nothing drawn or let go, frame after frame, once those far
  // away are let go.
  await settled(page);
  // They go once the scroll has rested (the owner's SCROLL_REST_MS).
  await page.clock.fastForward(400);
  const changes = await page.evaluate(async () => {
    const seen: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        seen.push(`${r.type} ${r.attributeName ?? ""} on ${el.className}`);
      }
    });
    watch.observe(document.querySelector(".ProseMirror")!, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-draw-pending", "style", "class"],
    });
    for (let i = 0; i < 60; i++)
      await new Promise((done) => requestAnimationFrame(done));
    watch.disconnect();
    return seen;
  });
  expect(changes).toEqual([]);
});
