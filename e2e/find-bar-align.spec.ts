import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";

// The find bar's Replace chevron sits on the centre line of the search
// field, shut or open, at every interface size; opening Replace moves
// nothing sideways, and its field lines up with the search field. Numbers
// from getBoundingClientRect, not pixels: the same in both engines.

const SIZES = [0.85, 1, 1.75];

async function boxes(page: Page) {
  return page.evaluate(() => {
    const r = (s: string, i = 0) => {
      const b = document.querySelectorAll(s)[i].getBoundingClientRect();
      return { x: b.x, left: b.left, right: b.right, cy: b.y + b.height / 2 };
    };
    return {
      chevron: r(".find-replace-chevron"),
      icon: r(".find-replace-chevron svg"),
      field: r(".find-replace-field", 0),
      replaceField: r(".find-replace-field", 1),
      close: r(".find-replace-close"),
      replaceAll: r(".find-replace-text", 1),
    };
  });
}

for (const scale of SIZES) {
  test(`the find bar's Replace chevron is centred on the search field, size ${scale}`, async ({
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
    const shut = await boxes(page);
    expect(Math.abs(shut.chevron.cy - shut.field.cy)).toBeLessThan(0.5);
    expect(Math.abs(shut.icon.cy - shut.field.cy)).toBeLessThan(0.5);

    await page
      .getByRole("button", { name: "Replace", exact: true })
      .first()
      .click();
    await expect(page.locator(".find-replace-rows[data-laid]")).toHaveCount(1);
    const open = await boxes(page);
    // Nothing moves sideways, and the chevron stays on the first row.
    expect(open.field.x).toBe(shut.field.x);
    expect(Math.abs(open.chevron.cy - open.field.cy)).toBeLessThan(0.5);
    expect(Math.abs(open.icon.cy - open.field.cy)).toBeLessThan(0.5);
    expect(Math.abs(open.replaceField.left - open.field.left)).toBeLessThan(
      0.5,
    );
    expect(Math.abs(open.replaceField.right - open.field.right)).toBeLessThan(
      0.5,
    );
    expect(Math.abs(open.replaceAll.right - open.close.right)).toBeLessThan(
      0.5,
    );
  });
}
