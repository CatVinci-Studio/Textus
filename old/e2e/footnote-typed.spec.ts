import { expect, test, type Page } from "@playwright/test";
import { openApp, sourceOf } from "./helpers";

// A footnote typed out reads as one, whichever way its marks went in
// (#927: saved as `\[^3]`, drawn as plain text).

const editor = '[data-active-tab="true"] .ProseMirror';

/** Each block's type and its children's, as the document holds them. */
const shape = (page: Page) =>
  page.evaluate(() => {
    type Json = { type: string; attrs?: { label?: string }; content?: Json[] };
    const doc = window.__pmView!.state.doc.toJSON() as Json;
    const of = (n: Json): string =>
      n.content ? `${n.type}(${n.content.map(of).join(",")})` : n.type;
    return (doc.content ?? []).map(of);
  });

test("a reference whose bracket was closed for the writer becomes one as the caret leaves it", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  // "[" brings its "]": the label goes between them and the caret moves on.
  await page.keyboard.type("Jump[^3");
  await page.keyboard.press("End");
  await page.keyboard.type(".");
  await expect
    .poll(() => shape(page))
    .toEqual(["paragraph(text,footnote_reference,text)"]);
  expect(await sourceOf(page)).toBe("Jump[^3].");
});

test("a paragraph opening with a reference and a colon is its definition, the note typed on in it", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("Jump[^3].");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[^3]: A note");
  await expect
    .poll(() => shape(page))
    .toEqual([
      "paragraph(text,footnote_reference,text)",
      "footnote_definition(paragraph(text))",
    ]);
  await page.keyboard.type(" kept.");
  expect(await sourceOf(page)).toBe("Jump[^3].\n\n[^3]: A note kept.");
});
