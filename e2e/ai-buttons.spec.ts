import { expect, test, type Page } from "@playwright/test";
import { openApp, pasteMarkdown } from "./helpers";

// The AI panel's one-click buttons: a grid while the conversation is
// empty, a click sending its ask at once on what it says it acts on, and
// a row of chips over the composer after.

const panel = (page: Page) => page.locator(".ai-tab");
const grid = (page: Page) => panel(page).locator(".ai-buttons-grid .ai-button");
const chips = (page: Page) =>
  panel(page).locator(".ai-buttons-chips .ai-button");

async function openPanel(page: Page) {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { language: "en", menuBarShown: false } });
  await pasteMarkdown(page, "# Chapter\n\nSome rather wordy words.");
  await page.getByRole("button", { name: "Textus AI" }).first().click();
}

test("the empty panel's buttons send their ask on the whole document, then become chips", async ({
  page,
}) => {
  await openPanel(page);
  await expect(grid(page)).toHaveText([
    "Polish",
    "Shorten",
    "Expand",
    "Proofread",
    "Summarize",
    "Translate",
  ]);
  await expect(panel(page).locator(".ai-buttons-scope")).toHaveText(
    "On the whole document",
  );

  await grid(page).first().click();
  // Sent at once, no typing: the mocked AI answers it.
  const turns = panel(page).locator(".inline-chat-messages");
  await expect(turns).toContainText("Polish the whole document");
  await expect(turns).toContainText("Canned dev-shim reply to:");

  // The conversation started: the grid gave way to one row of chips.
  await expect(grid(page)).toHaveCount(0);
  await expect(chips(page)).toHaveCount(6);
  await expect(chips(page).first()).toHaveText("Polish");
});

test("with a selection the line counts it, and a button acts on it", async ({
  page,
}) => {
  await openPanel(page);
  // The panel takes the keys as it opens: on a slow machine that can come
  // after the click into the document, so the selection is made again
  // until it is the document's.
  await expect(async () => {
    await page.getByRole("textbox", { name: "Document" }).locator("p").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+Home");
    await expect(panel(page).locator(".ai-buttons-scope")).toHaveText(
      "On the 24 selected characters",
      { timeout: 1000 },
    );
  }).toPass();
  await grid(page).nth(1).click();
  await expect(panel(page).locator(".inline-chat-messages")).toContainText(
    "Shorten the selected text",
  );
});

test("a number key presses its button while the panel has the keys", async ({
  page,
}) => {
  await openPanel(page);
  await grid(page).nth(2).focus();
  await page.keyboard.press("1");
  await expect(panel(page).locator(".inline-chat-messages")).toContainText(
    "Polish the whole document",
  );
});

test("Translate asks for a language once, then names it and runs in one click", async ({
  page,
}) => {
  await openPanel(page);
  await grid(page).last().click();
  // The language as the system names it: "Simplified Chinese", or with a
  // later CLDR (macOS's WebKit) "Chinese, Simplified".
  const chinese = await page.evaluate(() =>
    new Intl.DisplayNames(["en"], { type: "language", style: "short" }).of(
      "zh-Hans",
    )!,
  );
  await page.getByRole("menuitemradio", { name: chinese }).click();
  const turns = panel(page).locator(".inline-chat-messages");
  await expect(turns).toContainText(
    `Translate the whole document into ${chinese}`,
  );
  await expect(chips(page).last()).toHaveText(`Translate to ${chinese}`);
});

test("no buttons once every one is switched off", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, {
    settings: {
      language: "en",
      menuBarShown: false,
      aiButtonsHidden: [
        "polish",
        "tighten",
        "expand",
        "proofread",
        "summarize",
        "translate",
      ],
    },
  });
  await pasteMarkdown(page, "Some words.");
  await page.getByRole("button", { name: "Textus AI" }).first().click();
  await expect(panel(page).locator(".agent-panel-empty")).toBeVisible();
  await expect(grid(page)).toHaveCount(0);
});
