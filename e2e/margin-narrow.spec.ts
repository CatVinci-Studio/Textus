import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, pasteMarkdown, PHONE, settled } from "./helpers";

// Where a window has no room for a margin, a note waits behind a numbered
// mark after its passage and opens from there: a small card under the mark,
// or on a phone a card from the bottom. With room again it is back beside
// the text.

const doc = "# Trip\n\nThe harbour was quiet at dawn.\n\nSecond day.\n";

/** A note on "harbour", set as the notes plugin sets them. */
async function note(page: Page) {
  await page.evaluate(() => {
    const view = window.__pmView!;
    let from = 0;
    view.state.doc.descendants((node, pos) => {
      const at = node.isText ? (node.text ?? "").indexOf("harbour") : -1;
      if (at >= 0) from = pos + at;
    });
    view.dispatch(
      view.state.tr.setMeta("review-notes$", {
        type: "set",
        notes: [
          {
            id: "n1",
            from,
            to: from + 7,
            comment: "Which harbour?",
            num: 1,
            by: "me",
          },
        ],
      }),
    );
  });
}

test("a narrow window keeps a note behind its mark, opened there; a wide one beside the text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 760 });
  await openApp(page, { settings: { menuBarShown: false, language: "en" } });
  await pasteMarkdown(page, doc);
  await note(page);
  const mark = page.locator(".ProseMirror .review-badge");
  await expect(mark).toHaveText("1");
  await expect(page.locator(".review-note")).toHaveCount(0);

  await mark.click();
  const card = page.locator(".review-note-popover");
  await expect(card).toContainText("Which harbour?");
  // Whole inside the window.
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(520);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  await page.setViewportSize({ width: 1400, height: 760 });
  await settled(page);
  await expect(mark).toHaveCount(0);
  await expect(page.locator(".review-note")).toContainText("Which harbour?");
});

test("zoomed, a note's card stays beside its passage, clear of the text and inside the window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 760 });
  await openApp(page, { settings: { menuBarShown: false, language: "en" } });
  await pasteMarkdown(page, doc);
  await note(page);
  const card = page.locator(".review-note");
  await expect(card).toContainText("Which harbour?");
  const places = async () => {
    await settled(page);
    return page.evaluate(() => {
      const card = document.querySelector(".review-note")!;
      const text = document.querySelector(".ProseMirror p")!;
      const c = card.getBoundingClientRect();
      const t = text.getBoundingClientRect();
      return {
        card: { left: c.left, right: c.right, top: c.top },
        text: { right: t.right, top: t.top, bottom: t.bottom },
        size: parseFloat(getComputedStyle(text).fontSize),
      };
    });
  };
  const plain = await places();
  for (let i = 0; i < 3; i++) await emit(page, "menu-zoom-in");
  const zoomed = await places();
  expect(zoomed.size).toBeGreaterThan(plain.size * 1.2);
  for (const at of [plain, zoomed]) {
    expect(at.card.left).toBeGreaterThanOrEqual(at.text.right);
    expect(at.card.right).toBeLessThanOrEqual(1400);
    // Level with the paragraph it is about.
    expect(at.card.top).toBeGreaterThan(at.text.top - at.size * 2);
    expect(at.card.top).toBeLessThan(at.text.bottom + at.size);
  }
});

test.describe("on a phone", () => {
  test.use(PHONE);

  test("a note's mark opens it as a card from the bottom", async ({ page }) => {
    await openApp(page, { settings: { language: "en" } });
    await pasteMarkdown(page, doc);
    await note(page);
    const mark = page.locator(".ProseMirror .review-badge");
    await expect(mark).toHaveText("1");
    await mark.tap();
    const card = page.locator(".bottom-card");
    await expect(card).toContainText("Which harbour?");
    await expect(card.getByRole("button", { name: "Delete" })).toBeVisible();
  });
});
