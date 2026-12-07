import { expect, test } from "@playwright/test";
import { emit, openApp } from "./helpers";

// Settings > Appearance > Corners: the interface's shapes in three steps.

const PAPER = '[data-island="documents"]';
const corner = (el: Element) => getComputedStyle(el).borderTopLeftRadius;

for (const [corners, island] of [
  ["small", "8px"],
  ["square", "0px"],
] as const)
  test(`${corners} corners are on from the first frame`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 760 });
    await openApp(page, { settings: { corners } });
    await expect(page.locator("html")).toHaveAttribute("data-corners", corners);
    expect(await page.locator(PAPER).first().evaluate(corner)).toBe(island);
  });

test("the setting changes them at once, and Round is the look as it was", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { language: "en" } });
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
