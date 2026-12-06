import { expect, test, type Page } from "@playwright/test";
import { openApp, sourceOf } from "./helpers";

// The system's smart quotes (macOS, on by default) swap a typed quote for a
// curly one after it went in, by then paired or stepped over: the typed
// quote stays. Its other replacements (spelling) go ahead.

const editor = '[data-active-tab="true"] .ProseMirror';

/** The system's replacement of the paragraph's text from `from` to `to`
 *  with `text`, as WebKit sends it: a cancelable beforeinput carrying the
 *  text in its dataTransfer. Whether the page kept it from happening. */
function replace(page: Page, from: number, to: number, text: string) {
  return page.evaluate(
    ([selector, start, end, replacement]) => {
      const node = document.querySelector(`${selector} p`)!.firstChild!;
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", replacement);
      const event = new InputEvent("beforeinput", {
        inputType: "insertReplacementText",
        dataTransfer,
        targetRanges: [
          new StaticRange({
            startContainer: node,
            startOffset: start,
            endContainer: node,
            endOffset: end,
          }),
        ],
        bubbles: true,
        cancelable: true,
      });
      return !document.querySelector(selector)!.dispatchEvent(event);
    },
    [editor, from, to, text] as const,
  );
}

test("typed quotes stay straight under smart quotes; a spelling fix goes ahead", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "WebKit's InputEvent constructor drops dataTransfer and targetRanges",
  );
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type('"');
  await expect(page.locator(`${editor} p`)).toHaveText('""');
  expect(await replace(page, 0, 1, "“")).toBe(true);
  await page.keyboard.type('"');
  expect(await replace(page, 1, 2, "”")).toBe(true);
  await page.keyboard.type(" teh");
  expect(await replace(page, 3, 6, "the")).toBe(false);
  // A curly quote for something not a quote is the system's to make.
  expect(await replace(page, 3, 4, "“")).toBe(false);
  expect(await sourceOf(page)).toBe('"" teh');
});
