import { expect, test, type Page } from "@playwright/test";
import {
  mockInvoke,
  openApp,
  pasteMarkdown,
  selectionRead,
  settled,
  sourceOf,
  HOME,
  END,
  MAC,
} from "./helpers";

/** The system clipboard, for a real copy and paste. Playwright's WebKit
 *  grants no clipboard permission: there these run in Chromium alone. */
async function grantClipboard(page: Page) {
  const engine = page.context().browser()?.browserType().name();
  test.skip(
    engine === "webkit",
    "Playwright's WebKit has no clipboard permission",
  );
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
}

// What a paste puts in the markdown. The dev shim answers the image
// commands with canned srcs.

/** Dispatches a paste carrying exactly these clipboard flavors. */
async function paste(page: Page, flavors: Record<string, string>) {
  await page.evaluate((data) => {
    const target = document.querySelector<HTMLElement>(
      '[data-active-tab="true"] .ProseMirror',
    )!;
    target.focus();
    const transfer = new DataTransfer();
    for (const [type, value] of Object.entries(data))
      transfer.setData(type, value);
    target.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, flavors);
  await settled(page);
}

// A 1x1 PNG.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const editor = '[data-active-tab="true"] .ProseMirror';

test.beforeEach(async ({ page }) => {
  await openApp(page, { settings: { language: "en" } });
  await page.locator(editor).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
});

test("a screenshot pasted as a blob: image is stored in assets/", async ({
  page,
}) => {
  await mockInvoke(page, { save_pasted_image: { src: "assets/shot.png" } });
  // What WebKitGTK hands the page for a bitmap on the clipboard.
  const blobUrl = await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  }, PNG);
  await paste(page, { "text/html": `<img src="${blobUrl}">` });
  await expect(page.locator(`${editor} .image-view img`)).toHaveCount(1);
  await expect.poll(() => sourceOf(page)).toBe("![](assets/shot.png)");
});

/** Holds the next save_pasted_image until `releaseSave` - a slow disk or
 *  image host - and pastes a screenshot the way WebKitGTK hands it over. */
async function pasteScreenshotWithSlowSave(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __devInvokeResults: Record<string, unknown>;
      __releaseSave: () => void;
    };
    w.__devInvokeResults = {
      save_pasted_image: new Promise((resolve) => {
        w.__releaseSave = () => resolve({ src: "assets/shot.png" });
      }),
    };
  });
  const blobUrl = await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  }, PNG);
  await paste(page, { "text/html": `<img src="${blobUrl}">` });
}

function releaseSave(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { __releaseSave: () => void }).__releaseSave(),
  );
}

/** The srcs the document's images have (not the asset: URLs shown). */
function imageSrcs(page: Page): Promise<string[]> {
  return page
    .locator(`${editor} .image-view img`)
    .evaluateAll((imgs) =>
      imgs.map((img) => (img as HTMLImageElement).dataset.docSrc ?? ""),
    );
}

test("undo after a slow screenshot save never brings its blob: src back", async ({
  page,
}) => {
  await pasteScreenshotWithSlowSave(page);
  // Past the history's grouping delay, so the swap would be its own step.
  await page.waitForTimeout(800);
  await releaseSave(page);
  await expect.poll(() => imageSrcs(page)).toEqual(["assets/shot.png"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => imageSrcs(page)).toEqual([]);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => imageSrcs(page)).toEqual(["assets/shot.png"]);
});

test("a screenshot undone before its save lands comes back stored on redo", async ({
  page,
}) => {
  await pasteScreenshotWithSlowSave(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => imageSrcs(page)).toEqual([]);
  await releaseSave(page);
  await settled(page);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => imageSrcs(page)).toEqual(["assets/shot.png"]);
});

test("an image file copied in the file manager is pasted as an image, from a file list or a file:// link", async ({
  page,
}) => {
  // Copied by the backend from where it is, never read into the page.
  await mockInvoke(page, { save_image_file: { src: "assets/copied.png" } });
  await paste(page, {
    "text/uri-list": "file:///home/me/%E5%9B%BE/shot.png",
    "text/plain": "/home/me/图/shot.png",
  });
  // And a file:// link to one, as WebKitGTK renders a copied file.
  await mockInvoke(page, { save_image_file: { src: "assets/linked.png" } });
  await paste(page, {
    "text/html": '<a href="file:///home/me/shot.png">/home/me/shot.png</a>',
    "text/plain": "/home/me/shot.png",
  });
  const source = await sourceOf(page);
  expect(source).toContain("![](assets/copied.png)");
  expect(source).toContain("![](assets/linked.png)");
  expect(source).not.toContain("file://");
  expect(await invokedSources(page)).toEqual([
    "/home/me/图/shot.png",
    "/home/me/shot.png",
  ]);
});

/** The files the backend was asked to copy in as pictures. */
function invokedSources(page: Page) {
  return page.evaluate(() =>
    (
      (
        window as unknown as {
          __devInvokeCalls?: { cmd: string; source?: string }[];
        }
      ).__devInvokeCalls ?? []
    )
      .filter((call) => call.cmd === "save_image_file")
      .map((call) => call.source),
  );
}

/** A real Ctrl+V of `text` at the caret as it stands; paste() would
 *  refocus the editor and move the caret to the end. */
async function pasteHere(page: Page, text: string) {
  // On a Mac the test browser's clipboard write takes the caret from the
  // editor, and the paste lands at the end; CI's Linux has it right.
  test.skip(MAC, "the Mac test browser's clipboard moves the caret");
  await grantClipboard(page);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await page.keyboard.press("ControlOrMeta+v");
  await settled(page);
}

/** Puts the caret `n` characters into the first paragraph, selecting the
 *  next `select` characters. */
async function caretAt(page: Page, n: number, select = 0) {
  await page.locator(`${editor} p`).first().click();
  await page.keyboard.press(HOME);
  // One key a frame, as a hand types: the editor reads each move of the
  // selection (and opens a link's Markdown) before the next key lands.
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => done(null))),
    );
  };
  for (let i = 0; i < n; i++) await press("ArrowRight");
  for (let i = 0; i < select; i++) await press("Shift+ArrowRight");
}

test("a URL pasted inside a link's text joins it instead of splitting it", async ({
  page,
}) => {
  await pasteMarkdown(page, "Before [Textus](https://t.example) after.");
  // "Before [Tex|tus" - the caret on the link shows its Markdown, and the
  // URL goes into it as text.
  await caretAt(page, 11);
  await pasteHere(page, "https://inner.example");
  await page.keyboard.press(END);
  await expect(page.locator(`${editor} a`)).toHaveCount(1);
  expect(await sourceOf(page)).toBe(
    "Before [Texhttps://inner.exampletus](https://t.example) after.",
  );
});

test("a URL pasted over a link's URL only changes where it points", async ({
  page,
}) => {
  await pasteMarkdown(page, "Before [Textus](https://old.example) after.");
  // "Before [Textus](|https://old.example|)", in the link's Markdown.
  await caretAt(page, 16, 19);
  await pasteHere(page, "https://new.example");
  await page.keyboard.press(END);
  await expect(page.locator(`${editor} a`)).toHaveCount(1);
  expect(await sourceOf(page)).toBe(
    "Before [Textus](https://new.example) after.",
  );
});

/** What the system clipboard holds after a copy: its plain text and HTML. */
async function clipboardNow(page: Page) {
  return page.evaluate(async () => {
    const out: Record<string, string> = {};
    for (const item of await navigator.clipboard.read())
      for (const type of item.types)
        out[type] = await (await item.getType(type)).text();
    return out;
  });
}

const LINKED = "See [Textus](https://textus.md) and **bold** text.";

test("a copy's plain text is its Markdown source, and code copied inside a code block is the code alone", async ({
  page,
}) => {
  await grantClipboard(page);
  await pasteMarkdown(page, LINKED + "\n\n```js\nlet x = 1;\n```");
  await page.locator(`${editor} p`).first().click();
  // Out of the code block first: there Select All would take its code.
  await selectionRead(page);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  const clip = await clipboardNow(page);
  expect(clip["text/plain"]).toBe(LINKED + "\n\n```js\nlet x = 1;\n```");
  // The formatting travels in the HTML, for apps that take it.
  expect(clip["text/html"]).toContain('href="https://textus.md');

  await page.evaluate((sel) => {
    const code = document.querySelector(`${sel} pre code`)!;
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode() as Text;
    let last = first;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) last = n as Text;
    getSelection()!.setBaseAndExtent(first, 0, last, last.data.length);
  }, editor);
  // The editor takes the new selection before the copy, as after a drag.
  await selectionRead(page);
  await page.keyboard.press("ControlOrMeta+c");
  expect((await clipboardNow(page))["text/plain"]).toBe("let x = 1;");
});

test("Copy as Plain Text gives the words as they read; an old copy setting changes nothing", async ({
  page,
}) => {
  // A settings file that still has the old Copy setting loads, and Cmd+C
  // gives the Markdown source.
  await openApp(page, {
    settings: { language: "en", copyTextMode: "plain", plainTextMenu: true },
  });
  await grantClipboard(page);
  await pasteMarkdown(page, LINKED);
  const first = page.locator(`${editor} p`).first();
  await first.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  expect((await clipboardNow(page))["text/plain"]).toBe(LINKED);
  await first.click({ button: "right" });
  await page.locator(".context-menu-group", { hasText: "Copy As" }).click();
  await page
    .locator(".context-menu-item")
    .getByText("Plain Text", { exact: true })
    .click();
  await expect
    .poll(() =>
      clipboardNow(page)
        .then((c) => c["text/plain"])
        .catch(() => ""),
    )
    .toBe("See Textus (https://textus.md) and bold text.");
  // Beside it, the same selection as HTML code.
  await first.click({ button: "right" });
  await page.locator(".context-menu-group", { hasText: "Copy As" }).click();
  await page
    .locator(".context-menu-item")
    .getByText("HTML", { exact: true })
    .click();
  await expect
    .poll(() =>
      clipboardNow(page)
        .then((c) => c["text/plain"])
        .catch(() => ""),
    )
    .toMatch(
      /^<p>See <a href="https:\/\/textus\.md">Textus<\/a> and <strong>bold<\/strong> text\.<\/p>$/,
    );
});

test("the context menu's Copy and Paste keep the formatting, as Cmd+C and Cmd+V do", async ({
  page,
}) => {
  await grantClipboard(page);
  await pasteMarkdown(page, LINKED + "\n\nEnd.");
  const first = page.locator(`${editor} p`).first();
  await first.click();
  await page.keyboard.press("ControlOrMeta+a");
  await first.click({ button: "right" });
  await page
    .locator(".context-menu-item")
    .getByText("Copy", { exact: true })
    .click();
  // The menu's copy writes the clipboard asynchronously.
  await expect
    .poll(() =>
      clipboardNow(page)
        .then((c) => c["text/plain"])
        .catch(() => ""),
    )
    .toBe(LINKED + "\n\nEnd.");
  const last = page.locator(`${editor} p`).last();
  await last.click();
  await page.evaluate((sel) => {
    const text = [...document.querySelectorAll(`${sel} p`)].pop()!.firstChild!;
    getSelection()!.collapse(text, text.textContent!.length);
  }, editor);
  await last.click({ button: "right" });
  await page
    .locator(".context-menu-item")
    .getByText("Paste", { exact: true })
    .click();
  await expect(page.locator(`${editor} a`)).toHaveCount(2);
  await expect(
    page.locator(`${editor} strong, ${editor} .md-strong`),
  ).toHaveCount(2);
});

test("Paste as Plain Text keeps Markdown marks as text", async ({ page }) => {
  // Offered in the menu once Settings turns it on.
  await openApp(page, { settings: { language: "en", plainTextMenu: true } });
  await grantClipboard(page);
  await page.locator(editor).click();
  await page.evaluate(() => navigator.clipboard.writeText("**not bold**"));
  await page.locator(editor).click({ button: "right" });
  await page
    .locator(".context-menu-item")
    .getByText("Paste as Plain Text", { exact: true })
    .click();
  await expect(page.locator(`${editor} p`).first()).toHaveText("**not bold**");
  await expect(
    page.locator(`${editor} strong, ${editor} .md-strong`),
  ).toHaveCount(0);
});

test("an image's grip widens it; Esc while pulling puts it back", async ({
  page,
}) => {
  const wide = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><rect width="400" height="120" fill="#888"/></svg>',
  ).toString("base64");
  await pasteMarkdown(page, `![](data:image/svg+xml;base64,${wide})`);
  const image = page.locator(`${editor} .image-view`);
  await expect(image.locator("img")).toHaveJSProperty("complete", true);
  const before = await sourceOf(page);
  const pull = async (cancel: boolean) => {
    await image.hover();
    const grip = (await image.locator(".image-resize-handle").boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x - 60, grip.y + grip.height / 2, {
      steps: 6,
    });
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  };
  await pull(true);
  await settled(page);
  expect(await sourceOf(page)).toBe(before);
  await pull(false);
  await expect.poll(() => sourceOf(page)).not.toBe(before);
});
