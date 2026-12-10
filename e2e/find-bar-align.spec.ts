import { expect, test } from "@playwright/test";
import { misfits } from "./fit";
import { emit, openApp } from "./helpers";

// Opening Replace moves the search field nowhere, and the bar's controls
// stay clear of each other, at every interface size.

const SIZES = [0.85, 1, 1.75];

for (const scale of SIZES) {
  test(`opening Replace leaves the search field where it was, size ${scale}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 760 });
    await openApp(page, {
      settings: {
        menuBarShown: false,
        language: "en",
        uiTextScale: scale,
        uiSizeFollowsSystem: false,
      },
    });
    await page.locator(".ProseMirror:visible").first().click();
    await emit(page, "menu-find-replace");
    await expect(page.locator(".find-replace-bar")).toBeVisible();
    const field = page.locator(".find-replace-field").first();
    const shut = (await field.boundingBox())!;
    expect(await misfits(page, ".find-replace-bar")).toEqual([]);

    await page
      .getByRole("button", { name: "Replace", exact: true })
      .first()
      .click();
    await expect(page.locator(".find-replace-rows[data-laid]")).toHaveCount(1);
    const open = (await field.boundingBox())!;
    expect([open.x, open.y]).toEqual([shut.x, shut.y]);
    expect(await misfits(page, ".find-replace-bar")).toEqual([]);
  });
}
