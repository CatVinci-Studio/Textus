import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";

// Format › Footnote (#897): a reference at the caret, its note at the end
// with the caret in it, saved as standard `[^1]` and `[^1]: note`.

const doc = (page: Page) => page.locator(".ProseMirror:visible").first();
const source = (page: Page) => page.locator(".source-view .cm-content");

async function sourceOf(page: Page): Promise<string> {
  await emit(page, "menu-toggle-source-mode");
  await expect(source(page)).toBeVisible();
  return source(page).evaluate((e) =>
    [...e.querySelectorAll(".cm-line")]
      .map((line) => line.textContent)
      .join("\n"),
  );
}

test("Format › Footnote puts a reference at the caret and the caret in its note", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  await doc(page).click();
  await page.keyboard.type("A claim");
  await emit(page, "menu-insert-block", "footnote");
  await expect(
    doc(page).locator('sup[data-type="footnote_reference"]'),
  ).toHaveText("1");
  await page.keyboard.type("The source");
  await expect(
    doc(page).locator('dl[data-type="footnote_definition"] dd'),
  ).toHaveText("The source");
  expect((await sourceOf(page)).trimEnd()).toBe(
    "A claim[^1]\n\n[^1]: The source",
  );
});

test("the app-drawn Format menu has Footnote, and in source mode it writes the Markdown", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "Win32" });
    Object.defineProperty(navigator, "userAgent", {
      get: () => "Mozilla/5.0 (Win32) AppleWebKit/537.36 Chrome/157.0",
    });
  });
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: true, language: "en" } });
  await doc(page).click();
  await page.keyboard.type("Words");
  await emit(page, "menu-toggle-source-mode");
  await expect(source(page)).toContainText("Words");
  await source(page).click();
  await page.keyboard.press("End");
  await page
    .getByRole("menubar")
    .getByRole("menuitem", { name: "Format" })
    .click();
  await page
    .getByRole("menuitem")
    .filter({ hasText: /^Footnote/ })
    .click();
  await page.keyboard.type("note");
  await expect
    .poll(() =>
      source(page).evaluate((e) =>
        [...e.querySelectorAll(".cm-line")]
          .map((line) => line.textContent)
          .join("\n"),
      ),
    )
    .toBe("Words[^1]\n\n[^1]: note");
});
