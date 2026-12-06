import { expect, test, type Page } from "@playwright/test";
import { openApp, pasteMarkdown, PHONE, settled, sourceOf } from "./helpers";

// A task's box hangs in the list's margin where a bullet or a number
// stands, so a task's words start where every other item's do, at every
// level; the box is pressed there to tick it.

const editor = '[data-active-tab="true"] .ProseMirror';
const DOC = [
  "- b1\n  - b2\n    - b3",
  "1. n1\n   1. n2\n      1. n3",
  "- [ ] t1\n  - [ ] t2\n    - [x] t3",
].join("\n\nBetween\n\n");

/** Where each named item's words start, and the font size there. */
function starts(page: Page) {
  return page.evaluate((sel) => {
    const out: Record<string, { x: number; y: number; em: number }> = {};
    for (const p of document.querySelectorAll<HTMLElement>(`${sel} li > p`)) {
      const text = p.firstChild;
      if (!text || text.nodeType !== Node.TEXT_NODE) continue;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const r = range.getBoundingClientRect();
      out[text.textContent!] = {
        x: r.left,
        y: r.top + r.height / 2,
        em: parseFloat(getComputedStyle(p).fontSize),
      };
    }
    return out;
  }, editor);
}

const item = (page: Page, text: string) =>
  page.locator(`${editor} li`, { hasText: text }).last();

for (const scale of [0.85, 1, 1.75]) {
  test(`a task's words start where a bullet's and a number's do, at every level, size ${scale}`, async ({
    page,
  }) => {
    await openApp(page, {
      settings: {
        language: "en",
        uiTextScale: scale,
        uiSizeFollowsSystem: false,
      },
    });
    await pasteMarkdown(page, DOC);
    const at = await starts(page);
    for (const level of ["1", "2", "3"]) {
      expect(Math.abs(at[`t${level}`]!.x - at[`b${level}`]!.x)).toBeLessThan(1);
      expect(Math.abs(at[`t${level}`]!.x - at[`n${level}`]!.x)).toBeLessThan(1);
    }
  });
}

test("a task's box is pressed in the margin to tick it; its words take the caret, and the handle stands clear of it", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en" } });
  await pasteMarkdown(page, DOC);
  const at = await starts(page);
  const t2 = at.t2!;
  // The box's middle: left of the words by half the box and the gap.
  const box = { x: t2.x - 0.85 * t2.em, y: t2.y };
  await page.mouse.click(box.x, box.y);
  await expect(item(page, "t2")).toHaveAttribute("data-checked", "true");
  // The words beside it are words: the caret goes there, nothing ticks.
  await page.mouse.click(t2.x + 2, t2.y);
  await expect(item(page, "t2")).toHaveAttribute("data-checked", "true");
  await page.mouse.click(box.x, box.y);
  await expect(item(page, "t2")).toHaveAttribute("data-checked", "false");
  // A finger's or a mouse's reach: the whole box, a little round it.
  await page.mouse.click(box.x - 0.6 * t2.em, box.y + 0.5 * t2.em);
  await expect(item(page, "t2")).toHaveAttribute("data-checked", "true");

  await page.mouse.move(t2.x + 10, t2.y);
  const grip = page.locator('[data-active-tab="true"] .block-handle-grip');
  await expect(grip).toBeVisible();
  await settled(page);
  const g = (await grip.boundingBox())!;
  expect(g.x + g.width).toBeLessThanOrEqual(t2.x - 1.3 * t2.em);
  expect(await sourceOf(page)).toContain("- [ ] t1\n  - [x] t2\n    - [x] t3");
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("a task's box takes a fingertip's tap beside it, not one on its words", async ({
    page,
  }) => {
    await openApp(page, { settings: { language: "en" } });
    await pasteMarkdown(page, "- [ ] one\n- [ ] two\n- [ ] three");
    const at = await starts(page);
    const two = at.two!;
    // Fourteen pixels off the box's middle: inside a 44 pt target.
    await page.touchscreen.tap(two.x - 0.85 * two.em - 12, two.y + 12);
    await expect(item(page, "two")).toHaveAttribute("data-checked", "true");
    await expect(item(page, "one")).toHaveAttribute("data-checked", "false");
    await expect(item(page, "three")).toHaveAttribute("data-checked", "false");
  });
});
