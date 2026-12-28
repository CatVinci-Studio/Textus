import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, pasteMarkdown } from "./helpers";

// Settings › Appearance › Interface › Interface text: a font for the
// window, never for the document or its code.

const fontOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily);

test("a font chosen for the interface is the window's, not the document's", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false, uiFont: "Georgia" } });
  await pasteMarkdown(page, "# Title\n\nText with `code`\n");
  expect(await fontOf(page, ".tab-pill")).toMatch(/^"?Georgia/);
  for (const part of ["p", "h1", "p code"])
    expect(await fontOf(page, `.ProseMirror ${part}`)).not.toContain("Georgia");
  // One fold holds the font, the size and the sidebar's text.
  await emit(page, "menu-settings");
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("textus:open-settings-page", {
        detail: { page: "look-basic" },
      }),
    ),
  );
  const fold = page.locator(".settings-fold", { hasText: "界面文字" });
  await expect(fold.locator("summary")).toContainText("已调整");
  await fold.locator("summary").click();
  await fold.getByRole("combobox", { name: "界面字体" }).click();
  await page.getByRole("option", { name: "跟随系统" }).click();
  await expect(fold.locator("summary")).toContainText("默认");
  expect(await fontOf(page, ".tab-pill")).not.toContain("Georgia");
});

test("the reader's own CSS still sets the interface's font", async ({
  page,
}) => {
  await openApp(page, {
    settings: {
      menuBarShown: false,
      uiFont: "Georgia",
      customCss: ':root { --font-sans: "Mine", serif; }',
    },
  });
  await expect
    .poll(() => fontOf(page, ".tab-pill"))
    .toMatch(/^"?Mine"?, serif$/);
});
