import { expect, test } from "@playwright/test";
import { emit, openApp, pasteMarkdown } from "./helpers";

// Settings > Appearance > Corners: the interface's shapes in three steps.

const PAPER = '[data-island="documents"]';
// The left island's top right, beside the right one's: clear of the window's
// edges (square there) and of a first tab rising from its top left (square
// where no traffic lights push the tabs in, as on Linux).
const corner = (el: Element) => getComputedStyle(el).borderTopRightRadius;

for (const [corners, island] of [
  ["small", "8px"],
  ["square", "0px"],
] as const)
  test(`${corners} corners are on from the first frame`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 760 });
    await openApp(page, { settings: { corners } });
    await emit(page, "menu-split-right");
    await expect(page.locator(PAPER)).toHaveCount(2);
    await expect(page.locator("html")).toHaveAttribute("data-corners", corners);
    expect(await page.locator(PAPER).first().evaluate(corner)).toBe(island);
  });

test("the setting changes them at once, and Round is the look as it was", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { language: "en" } });
  await emit(page, "menu-split-right");
  await expect(page.locator(PAPER)).toHaveCount(2);
  const read = () => page.locator(PAPER).first().evaluate(corner);
  const round = await read();
  expect(parseFloat(round)).toBeGreaterThan(8);
  await emit(page, "menu-settings");
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("textus:open-settings-page", {
        detail: { page: "look-basic" },
      }),
    ),
  );
  const pick = page.getByRole("combobox", { name: "Corners" });
  await pick.click();
  await page.getByRole("option", { name: "Square" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-corners", "square");
  await expect.poll(read).toBe("0px");
  await pick.click();
  await page.getByRole("option", { name: "Round" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-corners");
  await expect.poll(read).toBe(round);
});

test("glass is on for what floats over the document, and the setting makes it solid", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { language: "en", menuBarShown: false } });
  await expect(page.locator("html")).toHaveAttribute("data-glass", "");
  await pasteMarkdown(page, "The harbour was quiet at dawn.");
  const look = async () => {
    await page.locator(".ProseMirror p").first().click({ button: "right" });
    const menu = page.locator(".floating-surface").first();
    await expect(menu).toBeVisible();
    const style = await menu.evaluate((el) => {
      const s = getComputedStyle(el);
      return { blur: s.backdropFilter, background: s.backgroundColor };
    });
    await page.keyboard.press("Escape");
    return style;
  };
  const glass = await look();
  expect(glass.blur).toContain("blur");
  // Not opaque: the page shows through.
  expect(glass.background).toMatch(/\/ 0\.7\)|, 0\.7\)/);

  await page.evaluate(() =>
    document.documentElement.removeAttribute("data-glass"),
  );
  const solid = await look();
  expect(solid.blur).toBe("none");
});

test("glass off in Settings is off from the first frame", async ({ page }) => {
  await openApp(page, { settings: { glass: false } });
  await expect(page.locator("html")).not.toHaveAttribute("data-glass");
});
