import { expect, test } from "@playwright/test";
import { emit, openApp, settled } from "./helpers";
import { openPath } from "./plugin-helpers";
import { startScrollWrites, stopScrollWrites } from "./scroll-writes";

// Back from source mode, the rendered editor puts its caret's line where
// it stood in the source, and that is the one place its page goes: no
// reading place put back first and the caret's a frame later.

test("back from source mode, the page goes once to where the caret was", async ({
  page,
}) => {
  const doc = Array.from({ length: 200 }, (_, i) => `Line ${i}.`).join("\n\n");
  await page.addInitScript((d) => (window.__devFs = { "/work/a.md": d }), doc);
  await openApp(page);
  await openPath(page, "/work/a.md");
  const editor = page.locator('[data-active-tab="true"] .ProseMirror');
  const scroller = page.locator('[data-active-tab="true"] .editor-scroll');
  await expect(editor).toContainText("Line 199.");
  await scroller.hover();
  await page.mouse.wheel(0, 3000);
  await settled(page);
  const line = editor.locator("p", { hasText: /^Line 100\.$/ });
  await line.scrollIntoViewIfNeeded();
  await line.click();
  await settled(page);
  await emit(page, "menu-toggle-source-mode");
  await expect(
    page.locator('[data-active-tab="true"] .cm-content'),
  ).toContainText("Line 100.");
  await settled(page);
  // Read on a little in the source: the caret's line is higher up now.
  await page.locator('[data-active-tab="true"] .cm-scroller').hover();
  await page.mouse.wheel(0, 150);
  await settled(page);
  // Where the caret's line is in the source, from the pane's top.
  const inSource = await page.evaluate(() => {
    const pane = document.querySelector(
      '[data-active-tab="true"] .cm-scroller',
    )!;
    const caret = [
      ...document.querySelectorAll('[data-active-tab="true"] .cm-line'),
    ]
      .find((l) => l.textContent === "Line 100.")!
      .getBoundingClientRect();
    return caret.top - pane.getBoundingClientRect().top;
  });
  await page.evaluate(startScrollWrites);
  await emit(page, "menu-toggle-source-mode");
  await expect(line).toBeVisible();
  await settled(page);
  const writes = await page.evaluate(stopScrollWrites);
  const framesWritten = writes.frames.filter((f) =>
    f.scroller.includes("editor-scroll"),
  ).length;
  const inEditor = await line.evaluate(
    (p) =>
      p.getBoundingClientRect().top -
      p.closest(".editor-scroll")!.getBoundingClientRect().top,
  );
  expect(framesWritten, JSON.stringify(writes)).toBeLessThanOrEqual(1);
  expect(Math.abs(inEditor - inSource)).toBeLessThan(40);
});
