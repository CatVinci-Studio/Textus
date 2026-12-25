import { expect, test } from "@playwright/test";
import { MAC, emit, openApp, pasteMarkdown, settled } from "./helpers";
import { jumpWhile, longDoc } from "./long-doc";

// Formulas, diagrams, HTML and embedded notes are drawn only within a few
// screens of the view: a document holding hundreds keeps a page the size
// of a few screens. The ones timed frame by frame, over hundreds of
// formulas or a very long document, are in bench/frames/heavy-views.spec.ts.

test("jumped straight to the end, the formulas there are drawn; folded and opened again, they come back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await openApp(page, { settings: { menuBarShown: false } });
  const blocks = Array.from(
    { length: 150 },
    (_, i) => `第 ${i} 段\n\n$$\n\\frac{a_{${i}}}{b} + \\sqrt{c}\n$$`,
  );
  await pasteMarkdown(page, `## 开头\n\n$$\nx^2\n$$\n\n${blocks.join("\n\n")}`);
  const scroller = page.locator(".editor-scroll").first();
  const formulas = page.locator(".ProseMirror .math-block-rendered");
  await scroller.evaluate((s) => s.scrollTo(0, 0));
  await expect(formulas.first().locator(".katex")).toBeVisible();
  // One jump to the far end: what is on screen there is drawn.
  await scroller.evaluate((s) => s.scrollTo(0, s.scrollHeight));
  await expect(formulas.last().locator(".katex")).toBeVisible();
  // Back at the top, the heading's section folded and opened again.
  await scroller.evaluate((s) => s.scrollTo(0, 0));
  await expect(formulas.first().locator(".katex")).toBeVisible();
  await page.locator(".ProseMirror h2").click();
  // The editor has the click's caret before the keys go to it.
  await expect
    .poll(() =>
      page.evaluate(
        () => !!window.getSelection()?.anchorNode?.parentElement?.closest("h2"),
      ),
    )
    .toBe(true);
  await page.keyboard.press(
    MAC ? "Meta+Alt+BracketLeft" : "Control+Shift+BracketLeft",
  );
  await expect(formulas.first()).toBeHidden();
  await page.keyboard.press(
    MAC ? "Meta+Alt+BracketRight" : "Control+Shift+BracketRight",
  );
  await expect(formulas.first().locator(".katex")).toBeVisible();
});

test("jumped to from the outline past many formulas, a heading lands at the top and stays", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await openApp(page, { settings: { menuBarShown: false } });
  const blocks = Array.from(
    { length: 120 },
    (_, i) => `第 ${i} 段\n\n$$\n\\frac{a_{${i}}}{b} + \\sqrt{c}\n$$`,
  );
  const after = Array.from({ length: 40 }, (_, i) => `后文 ${i}`);
  await pasteMarkdown(
    page,
    `${blocks.join("\n\n")}\n\n## 结尾\n\n${after.join("\n\n")}`,
  );
  const scroller = page.locator(".editor-scroll").first();
  await scroller.evaluate((s) => s.scrollTo(0, 0));
  await settled(page);
  // The editor taking the keys doesn't scroll it away (WebKit would, to
  // where it thought the caret was).
  await page.locator('[data-rail-id="outline"]').click();
  await page.locator(".outline-row", { hasText: "结尾" }).click();
  const end = page.locator(".ProseMirror h2", { hasText: "结尾" });
  await expect(end).toBeInViewport();
  await settled(page);
  const box = (await scroller.boundingBox())!;
  const top = (await end.boundingBox())!.y - box.y;
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(box.height / 3);
});

test("in a long document, find lands on a match far below and it stays on screen", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1000, height: 700 });
  await openApp(page, { settings: { menuBarShown: false } });
  await pasteMarkdown(page, longDoc("这里有一根针"));
  await page
    .locator(".editor-scroll")
    .first()
    .evaluate((s) => s.scrollTo(0, 0));
  await settled(page);
  await emit(page, "menu-find-replace");
  await page
    .locator(".find-replace-bar")
    .getByRole("textbox")
    .first()
    .fill("一根针");
  const match = page.locator(".find-match").first();
  await expect(match).toBeInViewport();
  await settled(page);
  await expect(match).toBeInViewport();
});

test("pictures loading above the screen as a document is read upward don't push what is on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await openApp(page, { settings: { menuBarShown: false } });
  // Loaded only as they come near, and not at once: those above load on
  // the way up, a moment after the page has moved on.
  await page.route("https://pictures.test/**", async (route) => {
    // Latency: the network's, the test's input.
    await new Promise((done) => setTimeout(done, 100));
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#ccc"/></svg>',
    });
  });
  const blocks = Array.from(
    { length: 300 },
    (_, i) =>
      `第 ${i} 段 ${"长文写作".repeat(20)}` +
      (i % 15 === 0 ? `\n\n![p${i}](https://pictures.test/${i}.svg)` : ""),
  );
  await pasteMarkdown(page, blocks.join("\n\n"));
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const scroller = page.locator(".editor-scroll").first();
  await scroller.evaluate((s) => s.scrollTo(0, s.scrollHeight));
  await settled(page);
  // Those near the end are there before the reading starts.
  await expect
    .poll(() =>
      scroller.evaluate((s) =>
        [...s.querySelectorAll("img")].every(
          (img) => img.loading === "lazy" || img.complete,
        ),
      ),
    )
    .toBe(true);
  await settled(page);
  const moves: number[] = [];
  for (let step = 0; step < 12; step++) {
    const moved = await jumpWhile(page, 600);
    if (moved !== null) moves.push(moved);
  }
  expect(moves.length).toBeGreaterThan(6);
  expect(moves.filter((moved) => Math.abs(moved) >= 0.5)).toEqual([]);
});

test("zoomed in, blocks let go far above keep the room they took, not the zoom's again", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1000, height: 700 });
  await openApp(page, { settings: { menuBarShown: false } });
  await pasteMarkdown(
    page,
    Array.from(
      { length: 1500 },
      (_, i) => `第 ${i} 段 ${"words to wrap ".repeat(10 + (i % 7) * 6)}`,
    ).join("\n\n"),
  );
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  // Zoomed: on Chromium (Windows) a box read inside the zoom is as drawn.
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  const scroller = page.locator(".editor-scroll").first();
  await expect
    .poll(() =>
      scroller.evaluate((s) =>
        parseFloat(
          getComputedStyle(s.closest("[data-tab-id]")!).getPropertyValue(
            "--content-zoom",
          ) || "1",
        ),
      ),
    )
    .toBeGreaterThan(1.5);
  await scroller.evaluate((s) => s.scrollTo(0, 0));
  await settled(page);
  const tops = () =>
    page.evaluate(() =>
      [...document.querySelector(".ProseMirror")!.children]
        .slice(0, 6)
        .map((el) => [
          el.classList.contains("lazy-block"),
          (el as HTMLElement).offsetHeight,
        ]),
    );
  const drawn = await tops();
  expect(drawn.every(([placeholder]) => !placeholder)).toBe(true);
  await scroller.evaluate((s) => s.scrollTo(0, s.scrollHeight));
  await settled(page);
  // Real time: far blocks go a moment after the last scroll (SCROLL_REST_MS).
  await expect
    .poll(async () => (await tops()).every(([placeholder]) => placeholder))
    .toBe(true);
  // Each holds its block's height and the margin it shared, in its own
  // units: not nothing, not the zoom applied twice.
  const held = await tops();
  held.forEach(([, height], i) => {
    const block = drawn[i][1] as number;
    expect(height, `block ${i}`).toBeGreaterThanOrEqual(block);
    expect(height, `block ${i}`).toBeLessThan(block * 1.3);
  });
});
