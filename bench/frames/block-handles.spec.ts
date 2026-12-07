import { expect, test, type Page } from "@playwright/test";
import { openApp, pasteMarkdown } from "../../e2e/helpers";

// A block's ⋮⋮ timed frame by frame (e2e/block-handles.spec.ts has the
// rest).

const editor = '[data-active-tab="true"] .ProseMirror';
const handle = '[data-active-tab="true"] .block-handle';
const block = (page: Page, text: string) =>
  page.locator(`${editor} > *`, { hasText: text }).first();

async function hover(page: Page, text: string) {
  const box = (await block(page, text).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await expect(page.locator(handle)).toBeVisible();
}

test("a block let go: its copy flies to where it landed, then goes @perf", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en" }, animations: true });
  await pasteMarkdown(page, "First\n\nSecond\n\nThird");
  await hover(page, "First");
  const grip = (await page
    .locator(`${handle} .block-handle-grip`)
    .boundingBox())!;
  const third = (await block(page, "Third").boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(third.x + 40, third.y + third.height - 2, { steps: 8 });
  await page.mouse.up();
  const ghost = page.locator(".block-drag-lift");
  expect(
    await ghost.evaluate((el) => el.getAnimations().length),
  ).toBeGreaterThan(0);
  await expect(ghost).toHaveCount(0);
  await expect(page.locator(`${editor} > p`)).toHaveText([
    "Second",
    "Third",
    "First",
  ]);
});
