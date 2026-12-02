import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";
import { openPath } from "./plugin-helpers";

const editor = (page: Page) =>
  page.locator('[data-active-tab="true"] .ProseMirror');

/** The app on a disk of two notes, with Settings' openInReadingMode on. */
async function withReadingMode(page: Page) {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    window.__devFs = { "/work/a.md": "# A\n", "/work/b.md": "# B\n" };
  });
  await openApp(page, { settings: { openInReadingMode: true } });
}

test("with Open documents in reading mode on, a file opens read-only and a new document stays editable (#885)", async ({
  page,
}) => {
  await withReadingMode(page);
  // The blank document the window starts with is written in.
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await openPath(page, "/work/a.md");
  await expect(editor(page)).toContainText("A");
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
});

test("reading mode turned off for a file stays off when it opens again", async ({
  page,
}) => {
  await withReadingMode(page);
  await openPath(page, "/work/a.md");
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await emit(page, "menu-toggle-read-only");
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await emit(page, "menu-close-tab");
  await openPath(page, "/work/b.md");
  await expect(editor(page)).toContainText("B");
  await openPath(page, "/work/a.md");
  await expect(editor(page)).toContainText("A");
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
});
