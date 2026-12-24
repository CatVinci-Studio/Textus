import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";
import { openPath } from "./plugin-helpers";

// A table's column widths, dragged, are there when the document opens
// again: kept on this device, never in the file (#953).

const DOC = "# Shop\n\n| Item | Price |\n| --- | --- |\n| Tea | 3 |\n";

const editor = (page: Page) =>
  page.locator('[data-active-tab="true"] .ProseMirror');
const column = (page: Page, index: number) =>
  editor(page).locator("tr").first().locator("th, td").nth(index);
const width = async (page: Page, index: number) =>
  Math.round((await column(page, index).boundingBox())!.width);
const stored = (page: Page) =>
  page.evaluate(() => localStorage.getItem("textus-table-widths") ?? "");

/** The first column's right edge dragged by `by` pixels. */
async function dragEdge(page: Page, by: number) {
  const box = (await column(page, 0).boundingBox())!;
  const x = box.x + box.width - 1;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 20, y);
  await page.mouse.move(x, y);
  await expect(
    editor(page).locator(".column-resize-handle").first(),
  ).toBeAttached();
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y);
  await page.mouse.move(x + by, y);
  await page.mouse.up();
}

test("a dragged column width is there when the document opens again, and never in the file", async ({
  page,
}) => {
  await page.addInitScript((doc) => {
    window.__devFs = { "/work/shop.md": doc, "/work/other.md": "Other.\n" };
  }, DOC);
  await openApp(page, { settings: { language: "en" } });
  await openPath(page, "/work/shop.md");
  await expect(column(page, 0)).toHaveText("Item");
  const before = await width(page, 0);
  await dragEdge(page, 90);
  await expect.poll(() => width(page, 0)).toBeGreaterThan(before + 60);
  const dragged = await width(page, 0);
  await expect.poll(() => stored(page)).toContain("/work/shop.md");

  // A new window: nothing of the old one but what was stored.
  await page.reload();
  await openPath(page, "/work/shop.md");
  await expect(column(page, 0)).toHaveText("Item");
  await expect.poll(() => width(page, 0)).toBe(dragged);
  // Shown so, not changed so: nothing to save, nothing to undo.
  await expect(page.locator(".tab-pill-dirty-dot")).toHaveCount(0);
  await editor(page).locator("h1").click();
  await page.keyboard.press("ControlOrMeta+z");
  expect(await width(page, 0)).toBe(dragged);

  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect(editor(page).locator("h1")).toContainText("Shop!");
  await emit(page, "menu-save-file");
  await expect
    .poll(() => page.evaluate(() => window.__devFs!["/work/shop.md"]))
    .toBe(DOC.replace("Shop", "Shop!"));
});

test("a drag undone is forgotten too", async ({ page }) => {
  await page.addInitScript((doc) => {
    window.__devFs = { "/work/shop.md": doc };
  }, DOC);
  await openApp(page, { settings: { language: "en" } });
  await openPath(page, "/work/shop.md");
  await expect(column(page, 0)).toHaveText("Item");
  const before = await width(page, 0);
  await dragEdge(page, 90);
  await expect.poll(() => stored(page)).toContain("/work/shop.md");
  await column(page, 0).click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => width(page, 0)).toBe(before);
  await expect.poll(() => stored(page)).not.toContain("/work/shop.md");
});
