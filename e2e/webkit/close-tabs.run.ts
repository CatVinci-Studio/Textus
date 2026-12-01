import { expect, test } from "@playwright/test";
import { openApp } from "./app";
import { watchEditors } from "../perf/memory-probe";
import { tabChurn } from "../perf/memory-scenarios";

// Tabs of mixed documents (formulas, diagrams, note links) opened and
// closed one after another, in the macOS app's own WebKit: nothing is left
// running against an editor that is gone. A diagram pass still drawing as
// its tab closed dispatched to the destroyed editor (Milkdown's
// contextNotFound), and note links asked with no folder to look in
// rejected unheard.
//   npx playwright test -c playwright.webkit-host.config.ts close-tabs

const heard = `window.__unhandled = [];
window.addEventListener("unhandledrejection", (e) =>
  window.__unhandled.push(String((e.reason && e.reason.stack) || e.reason)));
window.addEventListener("error", (e) => window.__unhandled.push(String(e.message)));`;

test("closing tabs leaves no promise or error unheard", async () => {
  const host = await openApp({
    scripts: [`(${watchEditors.toString()})()`, heard],
    settings: { newDocumentMode: "tab" },
  });
  try {
    await tabChurn(
      {
        evaluate: (fn, arg) =>
          host.evaluate(fn as never, arg as never, 600_000),
        process: async () => ({ residentMB: 0, footprintMB: 0, threads: 0 }),
        collectGarbage: async () => {},
      },
      { chars: 30_000, tabs: 8 },
    );
    const unheard = await host.evaluate(
      () => (window as unknown as { __unhandled: string[] }).__unhandled,
    );
    expect(unheard).toEqual([]);
  } finally {
    await host.close();
  }
});
