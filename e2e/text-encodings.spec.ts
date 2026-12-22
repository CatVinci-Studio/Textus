import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";
import { openPath } from "./plugin-helpers";

// A Chinese note saved as GBK (Windows Notepad, older editors) and a
// UTF-16 one open as text, are saved back in their own encoding, and turn
// UTF-8 only when the user converts them.

/** "# 第一章\n\n中文笔记。\n" in GBK's bytes. */
const GBK = "IyC12tK71cIKCtbQzsSxyrzHoaMK";
/** "\uFEFF# Tides\n\nTwice a day.\n" in UTF-16 LE's. */
const UTF16 =
  "//4jACAAVABpAGQAZQBzAAoACgBUAHcAaQBjAGUAIABhACAAZABhAHkALgAKAA==";

async function withFiles(page: Page) {
  await page.addInitScript(
    ([gbk, utf16]) => {
      const w = window;
      w.__devFs = { "/work/plain.md": "# Plain\n" };
      w.__devBinaryFiles = { "/work/笔记.md": gbk, "/work/tides.md": utf16 };
    },
    [GBK, UTF16],
  );
  await openApp(page, { settings: { language: "en" } });
}

const editor = (page: Page) =>
  page.locator('[data-active-tab="true"] .ProseMirror');
const badge = (page: Page) => page.locator(".document-corner .encoding-badge");
const written = (page: Page, path: string) =>
  page.evaluate(
    (p) => ({
      text: window.__devFiles?.[p],
      encoding: window.__devFsEncodings?.[p],
    }),
    path,
  );

test("a GBK document opens, saves back as GB18030, and turns UTF-8 when converted", async ({
  page,
}) => {
  await withFiles(page);
  await openPath(page, "/work/笔记.md");
  await expect(editor(page).locator("h1")).toHaveText("第一章");
  await expect(badge(page)).toHaveText("GB18030");

  await editor(page).locator("p").click();
  await page.keyboard.press("End");
  await page.keyboard.type("续");
  await emit(page, "menu-save-file");
  await expect
    .poll(() => written(page, "/work/笔记.md"))
    .toEqual({ text: "# 第一章\n\n中文笔记。续\n", encoding: "gb18030" });

  // Converted: unsaved till the save writes it as UTF-8.
  await badge(page).click();
  await page.getByRole("menuitem", { name: "Convert to UTF-8" }).click();
  await expect(page.locator(".tab-pill-dirty-dot")).toHaveCount(1);
  await emit(page, "menu-save-file");
  await expect
    .poll(async () => (await written(page, "/work/笔记.md")).encoding)
    .toBe("utf8");
  await expect(badge(page)).toHaveCount(0);
  await expect(page.locator(".tab-pill-dirty-dot")).toHaveCount(0);
});

test("a UTF-16 document opens and keeps its encoding; a UTF-8 one shows none", async ({
  page,
}) => {
  await withFiles(page);
  await openPath(page, "/work/tides.md");
  await expect(editor(page).locator("h1")).toHaveText("Tides");
  await expect(badge(page)).toHaveText("UTF-16 LE");
  await editor(page).locator("p").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await emit(page, "menu-save-file");
  await expect
    .poll(() => written(page, "/work/tides.md"))
    .toEqual({ text: "\uFEFF# Tides\n\nTwice a day.!\n", encoding: "utf16le" });

  await openPath(page, "/work/plain.md");
  await expect(editor(page).locator("h1")).toHaveText("Plain");
  await expect(badge(page)).toHaveCount(0);
});
