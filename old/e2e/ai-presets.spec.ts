import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

const editor = '[data-active-tab="true"] .ProseMirror';

test("a selection's menu runs a Textus AI preset in Quick Ask in one click", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en" } });
  await page.locator(editor).click();
  await page.keyboard.type("A long and rather wordy sentence.");
  await page.keyboard.press("ControlOrMeta+a");
  await page.locator(`${editor} p`).first().click({ button: "right" });
  await page.locator(".context-menu-group", { hasText: "Textus AI" }).click();
  await page
    .locator(".context-menu-item")
    .getByText("Shorten", { exact: true })
    .click();
  // Sent at once, as if typed in Quick Ask, the selection with it: the
  // mocked AI answers it.
  const quickAsk = page.locator(".inline-chat");
  await expect(quickAsk).toContainText(
    "Canned dev-shim reply to: A long and rather wordy sentence.",
  );
  await expect(quickAsk).toContainText("Shorten the selected text");
});

test("no presets without a selection", async ({ page }) => {
  await openApp(page, { settings: { language: "en" } });
  await page.locator(editor).click();
  await page.keyboard.type("Some words.");
  await page.locator(`${editor} p`).first().click({ button: "right" });
  await expect(page.locator(".context-menu-item").first()).toBeVisible();
  const ai = page.locator(".context-menu-group", { hasText: "Textus AI" });
  await ai.click();
  await expect(page.getByText("Ask AI…", { exact: true })).toBeVisible();
  await expect(page.getByText("Shorten", { exact: true })).toHaveCount(0);
});

test("no presets with Textus AI off", async ({ page }) => {
  await openApp(page, { settings: { language: "en", textusAi: false } });
  await page.locator(editor).click();
  await page.keyboard.type("Some words.");
  await page.keyboard.press("ControlOrMeta+a");
  await page.locator(`${editor} p`).first().click({ button: "right" });
  await expect(page.locator(".context-menu-item").first()).toBeVisible();
  await expect(page.getByText("Shorten", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Textus AI", { exact: true })).toHaveCount(0);
});
