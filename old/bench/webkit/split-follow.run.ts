import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../../e2e/scroll-writes";
import { bringToTop, PLACES, SPLIT_DOC } from "../../e2e/split-follow";

// Source and Preview kept at the same place in the document, in the macOS
// app's own WebKit, at 100% and zoomed: a heading after a 60-row table,
// a picture and a formula comes to the top of either side, and the other
// shows it at its top too; midway through the table, the same row
// (src/editor/modes/split-follow.ts). Each side written once a frame.
//   npx playwright test -c playwright.bench.config.ts --project=webkit-host split-follow

for (const zoom of [1, 1.5])
  test(`at zoom ${zoom}, either side's top shows what the other's does`, async () => {
    const host = await openApp({
      width: 1300,
      height: 800,
      settings: { menuBarShown: false, zoom },
    });
    try {
      await openDocument(host, "/runner/split-follow.md", SPLIT_DOC);
      await host.evaluate(() =>
        window.__devEmitTauriEvent("menu-toggle-split-view"),
      );
      const end = Date.now() + 60_000;
      while (
        !(await host.evaluate(
          () =>
            !!document.querySelector(
              '[data-active-tab="true"] .split-preview table',
            ) &&
            !!document.querySelector('[data-active-tab="true"] .cm-scroller'),
        ))
      ) {
        if (Date.now() > end) throw new Error("no split view");
        await pause(100);
      }
      await settled(host);
      await host.evaluate(startScrollWrites);
      const results = [];
      for (const place of PLACES)
        results.push({ place, at: await host.evaluate(bringToTop, place) });
      const writes = await host.evaluate(stopScrollWrites);
      const perFrame = Math.max(0, ...writes.frames.map((f) => f.count));
      record(`split follow at zoom ${zoom}`, { results, perFrame });
      for (const { place, at } of results) {
        const report = JSON.stringify({ place, zoom, at });
        expect(Math.abs(at.led), report).toBeLessThanOrEqual(2);
        expect(at.offset, report).not.toBeNull();
        expect(Math.abs(at.offset!), report).toBeLessThanOrEqual(at.line);
      }
      // One writer a frame for each side: the follower moved once.
      expect(perFrame, JSON.stringify(writes.byWriter)).toBeLessThanOrEqual(1);
    } finally {
      await host.close();
    }
  });
