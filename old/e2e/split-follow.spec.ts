import { expect, test } from "@playwright/test";
import { emit, openApp, settled } from "./helpers";
import { bringToTop, PLACES, SPLIT_DOC } from "./split-follow";

// In split view the side not in use goes to the same place in the
// document as the one scrolled, not the same proportion of its height: a
// table, a picture and a formula above are each a different height on
// either side (src/editor/modes/split-follow.ts).

for (const zoom of [1, 1.5])
  test(`at zoom ${zoom}, either side's top shows what the other's does`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1300, height: 800 });
    await openApp(page, { settings: { menuBarShown: false, zoom } });
    await page.evaluate((markdown) => {
      const w = window;
      w.__devFiles = { ...w.__devFiles, "/notes/split.md": markdown };
      w.__devEmitTauriEvent("tauri://drag-drop", {
        paths: ["/notes/split.md"],
        position: { x: 0, y: 0 },
      });
    }, SPLIT_DOC);
    await expect(
      page.locator('[data-active-tab="true"] .ProseMirror'),
    ).toContainText("Split follow");
    await emit(page, "menu-toggle-split-view");
    await expect(
      page.locator('[data-active-tab="true"] .split-preview table'),
    ).toBeVisible();
    // The source side's editor is made apart from the preview: both are
    // there before either is scrolled.
    await expect(
      page.locator('[data-active-tab="true"] .split-source .cm-scroller'),
    ).toBeVisible();
    await settled(page);
    for (const place of PLACES) {
      const at = await page.evaluate(bringToTop, place);
      const report = JSON.stringify({ place, zoom, at });
      expect(Math.abs(at.led), report).toBeLessThanOrEqual(2);
      // Drawn on the other side, at its top: within one line of it.
      expect(at.offset, report).not.toBeNull();
      expect(Math.abs(at.offset!), report).toBeLessThanOrEqual(at.line);
    }
  });
