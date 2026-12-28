import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

// How the document reads is changed where it is read: the word count in the
// page's corner, pressed, lists the text size, the column's width, light or
// dark and the theme. Each is the settings table's own setting, so its row
// in Settings shows what was picked here.

test("the word count, pressed, changes the document's text size, and Settings shows the same", async ({
  page,
}) => {
  await openApp(page);
  await page.locator('[data-active-tab="true"] .ProseMirror').click();
  await page.keyboard.type("one two three");
  const size = () =>
    page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--doc-font-size"),
    );
  expect(await size()).toBe("");

  await page.locator(".document-corner .word-count").click();
  await page.getByRole("menuitem", { name: "正文字号" }).click();
  await page.getByRole("menuitemradio", { name: "20 px" }).click();
  await expect.poll(size).toBe("20px");

  // The same setting, in its row.
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("textus:open-settings-page", {
        detail: { page: "look-basic" },
      }),
    ),
  );
  const fold = page.locator(".settings-fold", { hasText: "正文文字" });
  await fold.locator("summary").click();
  await expect(fold.getByRole("combobox", { name: "正文字号" })).toContainText(
    "20 px",
  );
});

test("the word count's menu sets the column's width", async ({ page }) => {
  await openApp(page);
  await page.locator('[data-active-tab="true"] .ProseMirror').click();
  await page.keyboard.type("one two three");
  await page.locator(".document-corner .word-count").click();
  await page.getByRole("menuitem", { name: "正文宽度" }).click();
  await page.getByRole("menuitemradio", { name: "铺满" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-content-width",
    "full",
  );
});
