import { expect, test } from "@playwright/test";
import { openApp, sourceOf } from "./helpers";

// Bold, italic and the other spans hold their delimiters as text: hidden
// while the caret is away, shown and edited as text while it is there.
// Typed, stepped over and deleted with real keys in both engines.

const editor = '[data-active-tab="true"] .ProseMirror';
const span = `${editor} .md-span`;
const line = `${editor} p`;
const shown = { useInnerText: true };

test("typed bold shows its stars only under the caret, and keys treat them as text", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("a **bold** word");
  // The caret is away: the bold reads without its stars.
  await expect(page.locator(span)).toHaveText("bold", shown);
  await expect(page.locator(line)).toHaveText("a bold word", shown);

  // Back to just after the bold: its stars show.
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator(span)).toHaveText("**bold**", shown);
  // One step in: past the closing stars, so typing is in the bold.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("x");
  await expect(page.locator(span)).toHaveText("**boldx**", shown);
  // Out again and typing is outside it.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("y");
  await expect(page.locator(line)).toHaveText("a boldxy word", shown);

  // Backspace over the "y" and then the closing stars, as one: the rest
  // is text that keeps its opening stars.
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(page.locator(span)).toHaveCount(0);
  await expect(page.locator(line)).toHaveText("a **boldx word", shown);
  // Typed again, it is bold again.
  await page.keyboard.type("**");
  await expect(page.locator(span)).toHaveCount(1);
  expect(await sourceOf(page)).toBe("a **boldx** word");
});

test("a star opens italic to type in, and Backspace takes the empty pair", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("a *");
  await expect(page.locator(span)).toHaveText("**", shown);
  await page.keyboard.type("b");
  await expect(page.locator(span)).toHaveText("*b*", shown);
  await page.keyboard.press("Backspace");
  await expect(page.locator(span)).toHaveText("**", shown);
  await page.keyboard.press("Backspace");
  await expect(page.locator(span)).toHaveCount(0);
  await page.keyboard.type("c");
  expect(await sourceOf(page)).toBe("a c");
});

test("the bold shortcut wraps a selection and takes it off again", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("one two");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.locator(span)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.locator(span)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+b");
  // Typing replaces the selected words, still bold.
  await page.keyboard.type("2");
  expect(await sourceOf(page)).toBe("one **2**");
});
