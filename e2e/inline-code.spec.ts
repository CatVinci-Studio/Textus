import { expect, test } from "@playwright/test";
import { openApp, sourceOf } from "./helpers";

// Inline code holds its backticks as text: hidden while the caret is away,
// shown and edited as text while it is there. Typed, stepped over and
// deleted with real keys in both engines.

const editor = '[data-active-tab="true"] .ProseMirror';
const code = `${editor} code.md-code-span`;

const line = `${editor} p`;
const shown = { useInnerText: true };

test("typed inline code shows its backticks only under the caret, and keys treat them as text", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("run `npm i` now");
  // The caret is away: the code reads without its backticks.
  await expect(page.locator(code)).toHaveText("npm i", shown);

  // Back to just after the code: its backticks show.
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator(code)).toHaveText("`npm i`", shown);
  // One step in: past the closing backtick, so typing is in the code.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("x");
  await expect(page.locator(code)).toHaveText("`npm ix`", shown);
  // Out again and typing is outside it.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("y");
  // The caret is past the "y" now, away from the code: hidden again.
  await expect(page.locator(line)).toHaveText("run npm ixy now", shown);

  // Backspace over the "y" and then the closing backtick: the rest is text.
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(page.locator(code)).toHaveCount(0);
  await expect(page.locator(line)).toHaveText("run `npm ix now", shown);
  // Typed again, it is code again.
  await page.keyboard.type("`");
  await expect(page.locator(code)).toHaveCount(1);
  expect(await sourceOf(page)).toBe("run `npm ix` now");
});

test("a backtick alone opens code to type in, and Backspace takes the empty pair", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("a `");
  await expect(page.locator(code)).toHaveText("``", shown);
  await page.keyboard.type("b");
  await expect(page.locator(code)).toHaveText("`b`", shown);
  await page.keyboard.press("Backspace");
  await expect(page.locator(code)).toHaveText("``", shown);
  await page.keyboard.press("Backspace");
  await expect(page.locator(code)).toHaveCount(0);
  await page.keyboard.type("c");
  expect(await sourceOf(page)).toBe("a c");
});
