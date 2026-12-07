import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";
import { openPath } from "./plugin-helpers";

/**
 * View › Track My Changes: the writer's edits show as marked changes with
 * margin cards, and the kept original survives a reopen.
 */

const PATH = "/notes/draft.md";
const DOC = "The harbour was quiet at dawn.\n";
const editor = '[data-active-tab="true"] .ProseMirror';

async function openDraft(page: Page, kept?: string) {
  await page.addInitScript(
    ({ path, doc, kept }) => {
      const w = window;
      w.__devFiles = { [path]: doc };
      if (kept) w.__devOwnNotes = { [`revisions:${path}`]: kept };
    },
    { path: PATH, doc: DOC, kept },
  );
  await openApp(page, { settings: { language: "en" } });
  await openPath(page, PATH);
  await expect(page.locator(editor)).toContainText("at dawn");
  // In the document, as a writer is before using its menu.
  await page.locator(`${editor} p`).first().click();
  await expect(page.locator(editor)).toBeFocused();
}

/** Track My Changes switched, the document saying so by then: turning it
 *  on reads the kept original first, and what is typed before that is done
 *  isn't tracked. */
async function toggleTracking(page: Page) {
  const tracking = page.locator(`${editor}[data-tracking]`);
  const was = await tracking.count();
  await emit(page, "menu-track-changes");
  await expect(tracking).toHaveCount(was ? 0 : 1);
}

/** Replaces `word` in the first paragraph by typing over it. The word is
 *  picked until the pick holds: tracking, just turned on, may still place
 *  the caret once more. */
async function retype(page: Page, word: string, by: string) {
  await expect(async () => {
    await page.locator(editor).evaluate((root, word) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode()!;
      while (!text.textContent!.includes(word)) text = walker.nextNode()!;
      const at = text.textContent!.indexOf(word);
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + word.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    }, word);
    const held = await page.evaluate(
      () =>
        new Promise<string>((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => done(String(getSelection()))),
          ),
        ),
    );
    expect(held).toBe(word);
  }).toPass();
  await page.keyboard.type(by);
}

const kept = (page: Page) =>
  page.evaluate(
    (path) => (window.__devOwnNotes ?? {})[`revisions:${path}`] ?? null,
    PATH,
  );

/** What the document's file holds. */
const file = (page: Page) =>
  page.evaluate((path) => window.__devFiles![path], PATH);

const save = (page: Page) => emit(page, "menu-save-file");

test("the writer's own changes look as the AI's do", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openDraft(page);
  await toggleTracking(page);
  await retype(page, "quiet", "still");
  await expect(page.locator(".own-insert")).toHaveText("still");
  await page.locator(".review-bar-view-button").click();
  await page
    .getByRole("menuitemradio", { name: "All in the text", exact: true })
    .click();
  const look = (selector: string, as?: string) =>
    page.evaluate(
      ([selector, as]) => {
        let el = document.querySelector<HTMLElement>(selector!);
        if (as) {
          // One of the AI's, beside the writer's own.
          const probe = document.createElement("span");
          probe.className = as;
          probe.style.animation = "none";
          el!.parentElement!.append(probe);
          el = probe;
        }
        const style = getComputedStyle(el!);
        const out = {
          color: style.color,
          background: style.backgroundColor,
          line: style.textDecorationLine,
          strike: style.textDecorationColor,
          radius: style.borderRadius,
        };
        if (as) el!.remove();
        return out;
      },
      [selector, as] as const,
    );
  expect(await look(".own-delete")).toEqual(
    await look(".own-delete", "pending-delete"),
  );
  expect(await look(".own-insert")).toEqual(
    await look(".own-delete", "pending-insert"),
  );
});

test("without room for a margin, a change is whole in the text with its ✓ / ✕", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 760 });
  await openDraft(page);
  await toggleTracking(page);
  // The full stop, picked until the pick holds (retype): keys pressed
  // right after tracking turned on lost their selection to the caret it
  // still placed, and the "!" was typed in beside the stop.
  await retype(page, ".", "!");
  // Result is the view chosen; its original would be in the margin.
  await expect(page.locator(".own-delete")).toBeVisible();
  await expect(page.locator(".own-insert")).toBeVisible();
  await expect(page.locator(".revision-note")).toHaveCount(0);
  await page.locator(".own-pick .pending-pick-keep").click();
  await expect(page.locator(".own-insert, .own-delete")).toHaveCount(0);
  await expect(page.locator(editor)).toContainText("at dawn.");
});

test("tracked edits show struck and marked, each to accept or reject", async ({
  page,
}) => {
  await openDraft(page);
  await toggleTracking(page);
  await retype(page, "quiet", "still");
  await expect(page.locator(".own-delete")).toHaveText("quiet");
  await expect(page.locator(".own-insert")).toHaveText("still");
  const card = page.locator(".revision-note", { hasText: "quiet" });
  await expect(card.locator(".review-note-mark-me")).toHaveText("Me");

  // Rejected: back to the original.
  await card.getByRole("button", { name: /Keep the original/i }).click();
  await expect(page.locator(".own-delete")).toHaveCount(0);
  await expect(page.locator(editor)).toContainText("was quiet at dawn");
});

test("the review bar counts the writer's changes, steps through them and decides them all", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await openDraft(page);
  await toggleTracking(page);
  await retype(page, "quiet", "still");
  await retype(page, "dawn", "dusk");
  const bar = page.getByRole("toolbar", { name: "Revision" });
  await expect(bar).toContainText("2 changes");
  await bar.getByRole("button", { name: "Next edit" }).click();
  await expect(bar).toContainText("1 / 2");
  await bar.getByRole("button", { name: "Next edit" }).click();
  await expect(bar).toContainText("2 / 2");

  await bar.getByRole("button", { name: "Accept" }).click();
  await expect(page.locator(".own-insert, .own-delete")).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  await expect(page.locator(editor)).toContainText("was still at dusk");
});

test("the writer's changes take the review bar's views, as Textus AI's do", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openDraft(page);
  await toggleTracking(page);
  await retype(page, "quiet", "still");
  const shown = (part: string) =>
    page
      .locator(part)
      .evaluate(
        (el) =>
          getComputedStyle(el).display !== "none" &&
          getComputedStyle(el).fontSize !== "0px",
      );
  const card = page.locator(".revision-note");
  const view = async (name: string) => {
    await page.locator(".review-bar-view-button").click();
    await page.getByRole("menuitemradio", { name, exact: true }).click();
  };

  // Result only (the default): the new word, the original in its card.
  expect(await shown(".own-delete")).toBe(false);
  expect(await shown(".own-insert")).toBe(true);
  await expect(card).toContainText("quiet");

  await view("Original in the text, changes in the margin");
  expect(await shown(".own-delete")).toBe(true);
  expect(await shown(".own-insert")).toBe(false);
  await expect(card).toContainText("still");

  await view("All in the text");
  expect(await shown(".own-delete")).toBe(true);
  expect(await shown(".own-insert")).toBe(true);
  // Everything in the text, the ✓ / ✕ too: no card repeats it.
  await expect(card).toHaveCount(0);
  await page.locator(".own-pick .pending-pick-take").click();
  await expect(page.locator(".own-insert, .own-delete")).toHaveCount(0);
  await expect(page.locator(editor)).toContainText("was still at dawn");

  // In the original's view, text only added waits in its card.
  await page.locator(editor).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Gulls cried.");
  await view("Original in the text, changes in the margin");
  await expect(page.locator(".own-insert")).toHaveCSS("font-size", "0px");
  await expect(card).toContainText("Gulls cried.");
});

test("saved, the file keeps the original and the changes are kept beside it, as Textus AI's are", async ({
  page,
}) => {
  await openDraft(page);
  await toggleTracking(page);
  await retype(page, "quiet", "still");
  await save(page);
  // The file: the original. Beside it: the original and the changed text.
  await expect.poll(() => file(page)).toContain("was quiet at dawn");
  await expect.poll(() => kept(page)).toContain("still at dawn");
  const sidecar = JSON.parse((await kept(page))!);
  expect(sidecar.base).toContain("quiet at dawn");
  expect(sidecar.revised).toContain("still at dawn");
  // Still shown as a change, to decide.
  await expect(page.locator(".own-insert")).toHaveText("still");

  // Accepted: into the file at once, nothing left beside it to decide.
  await page
    .locator(".revision-note", { hasText: "quiet" })
    .getByRole("button", { name: /Take this revision/i })
    .click();
  await expect(page.locator(".own-insert, .own-delete")).toHaveCount(0);
  await expect.poll(() => file(page)).toContain("was still at dawn");

  // Stopped: the sidecar goes, the file holds the text.
  await toggleTracking(page);
  await expect.poll(() => kept(page)).toBeNull();
  await expect.poll(() => file(page)).toContain("was still at dawn");
});

test("tracking carries on when the document opens again", async ({ page }) => {
  // The file holds the original; the changed text is kept beside it.
  await openDraft(
    page,
    JSON.stringify({
      base: DOC,
      revised: "The harbour was still at dawn.\n",
    }),
  );
  await expect(page.locator(editor)).toContainText("still at dawn");
  await expect(page.locator(".own-delete")).toHaveText("quiet");
  await expect(page.locator(".own-insert")).toHaveText("still");
});

test("closed with changes still to decide, it says they are kept", async ({
  page,
}) => {
  await openDraft(page);
  // A second tab, so closing the draft leaves the window open.
  await emit(page, "menu-new-file");
  await page.locator(".tab-bar .tab-pill-title", { hasText: "draft" }).click();
  // Back in the document, its caret placed again, before a word is picked:
  // the tab coming to the front puts the caret where it was left.
  await page.locator(`${editor} p`).first().click();
  await expect(page.locator(editor)).toBeFocused();
  await toggleTracking(page);
  await retype(page, "quiet", "still");
  await save(page);
  await expect.poll(() => kept(page)).toContain("still at dawn");
  await emit(page, "menu-close-tab");
  await expect(page.locator(".notice")).toContainText(
    "Changes to decide in draft.md: 1",
  );
});
