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

/** "# 价格\\n\\n咖啡 € 5\\n" as Windows Notepad's ANSI writes it: the euro
 *  sign the single byte 0x80. */
const CP936 = "IyC827jxCgq/p7fIIIAgNQo=";

async function withFiles(page: Page) {
  await page.addInitScript(
    ([gbk, utf16, cp936]) => {
      const w = window;
      w.__devFs = { "/work/plain.md": "# Plain\n" };
      w.__devBinaryFiles = {
        "/work/笔记.md": gbk,
        "/work/tides.md": utf16,
        "/work/价格.md": cp936,
      };
    },
    [GBK, UTF16, CP936],
  );
  await openApp(page, { settings: { language: "en" } });
}

const editor = (page: Page) =>
  page.locator('[data-active-tab="true"] .ProseMirror');
const badge = (page: Page) => page.locator(".document-corner .encoding-badge");
/** Whether the caret sits in the document's paragraph, and (`atEnd`) at
 *  its end. */
const caretInParagraph = (page: Page, atEnd: boolean) =>
  editor(page).evaluate((el, atEnd) => {
    const sel = getSelection();
    const p = el.querySelector("p");
    if (!sel?.anchorNode || !p?.contains(sel.anchorNode)) return false;
    if (!atEnd) return true;
    const rest = document.createRange();
    rest.setStart(sel.anchorNode, sel.anchorOffset);
    rest.setEnd(p, p.childNodes.length);
    return sel.isCollapsed && rest.toString() === "";
  }, atEnd);

/** `text` typed at the paragraph's end. Each key waits for the caret: on a
 *  loaded runner a key sooner than the click's caret lands where the
 *  browser left it (the heading). */
async function typeAtParagraphEnd(page: Page, text: string) {
  await editor(page).locator("p").click();
  await expect.poll(() => caretInParagraph(page, false)).toBe(true);
  await page.keyboard.press("End");
  await expect.poll(() => caretInParagraph(page, true)).toBe(true);
  await page.keyboard.type(text);
}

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

  await typeAtParagraphEnd(page, "续");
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
  await typeAtParagraphEnd(page, "!");
  await emit(page, "menu-save-file");
  await expect
    .poll(() => written(page, "/work/tides.md"))
    .toEqual({ text: "\uFEFF# Tides\n\nTwice a day.!\n", encoding: "utf16le" });

  await openPath(page, "/work/plain.md");
  await expect(editor(page).locator("h1")).toHaveText("Plain");
  await expect(badge(page)).toHaveCount(0);
});

test("a Windows ANSI file with a euro sign opens as GBK, saves back so, and offers UTF-8 for what GBK lacks", async ({
  page,
}) => {
  await withFiles(page);
  await openPath(page, "/work/价格.md");
  await expect(editor(page).locator("p")).toHaveText("咖啡 € 5");
  await expect(badge(page)).toHaveText("GBK");

  await typeAtParagraphEnd(page, "0");
  await emit(page, "menu-save-file");
  await expect
    .poll(() => written(page, "/work/价格.md"))
    .toEqual({ text: "# 价格\n\n咖啡 € 50\n", encoding: "gbk" });

  // An emoji GBK has no byte for: not saved until the user takes UTF-8.
  await page.keyboard.type(" 😀");
  await emit(page, "menu-save-file");
  const dialog = page.locator(".app-dialog");
  await expect(dialog).toContainText("GBK");
  await dialog.getByRole("button", { name: "Convert to UTF-8" }).click();
  await expect
    .poll(() => written(page, "/work/价格.md"))
    .toEqual({ text: "# 价格\n\n咖啡 € 50 😀\n", encoding: "utf8" });
  await expect(badge(page)).toHaveCount(0);
});
