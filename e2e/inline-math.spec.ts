import { expect, test } from "@playwright/test";
import { openApp, sourceOf } from "./helpers";

// An inline formula holds its dollars as text: hidden behind the drawn
// formula while the caret is away, shown and edited as text while it is
// there. Typed, stepped over and deleted with real keys in both engines.

const editor = '[data-active-tab="true"] .ProseMirror';
const math = `${editor} .math-inline`;
const drawn = `${editor} .math-inline-rendered`;
const line = `${editor} p`;
const shown = { useInnerText: true };

test("a typed formula is drawn once the caret leaves it, and keys treat its dollars as text", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("so $x^2$ is");
  // The caret is away: the formula is drawn, its source hidden.
  await expect(page.locator(drawn)).toHaveCount(1);
  await expect(page.locator(math)).toHaveText("", shown);

  // Back to just after the formula: its source shows, dollars and all.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  await expect(page.locator(drawn)).toHaveCount(0);
  await expect(page.locator(math)).toHaveText("$x^2$", shown);
  // One step in: past the closing dollar, so typing is in the formula.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("+");
  await expect(page.locator(math)).toHaveText("$x^2+$", shown);
  // Out again and typing is outside it.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("y");
  // The caret is past the "y" now, away from the formula: drawn again.
  await expect(page.locator(drawn)).toHaveCount(1);
  await expect(page.locator(line)).toContainText("y is", shown);

  // Backspace over the "y" and then the closing dollar: the rest is text.
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(page.locator(math)).toHaveCount(0);
  await expect(page.locator(line)).toHaveText("so $x^2+ is", shown);
  // Typed again, it is a formula again.
  await page.keyboard.type("$");
  await expect(page.locator(math)).toHaveCount(1);
  expect(await sourceOf(page)).toBe("so $x^2+$ is");
});

test("a dollar opens a pair to type in, and Backspace takes the empty pair", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(editor).click();
  await page.keyboard.type("a $");
  await expect(page.locator(math)).toHaveText("$$", shown);
  await page.keyboard.type("b");
  await expect(page.locator(math)).toHaveText("$b$", shown);
  await page.keyboard.press("Backspace");
  await expect(page.locator(math)).toHaveText("$$", shown);
  await page.keyboard.press("Backspace");
  await expect(page.locator(math)).toHaveCount(0);
  await page.keyboard.type("c");
  expect(await sourceOf(page)).toBe("a c");
});
