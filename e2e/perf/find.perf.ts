import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type { PreviewServer } from "vite";
import { emit, openApp } from "../helpers";
import { mixedMillion } from "./mixed-doc";
import {
  benchUse,
  ENGINE,
  frameStats,
  installFrameProbe,
  LABEL,
  openDocument,
  pct,
  peakMB,
  PNG,
  probeStart,
  probeStop,
  r1,
  rendererMB,
  renderers,
  serve,
  throttle,
} from "./bench-page";

/**
 * Find and replace in a large document: opening the bar, typing the query,
 * stepping through matches, Replace, Replace All and its undo and redo,
 * each from its key or click to the frame that shows it, and the
 * renderer's memory around Replace All. Measures, asserts nothing; not CI.
 * Env: BENCH_ENGINE (webkit|chromium), BENCH_CPU (Chromium throttle, 4
 * also caps the heap at 1 GB), FIND_DOC (mixed-<k>k, default 1500k),
 * FIND_QUERY (default 的), BENCH_LABEL.
 */

const PORT = Number(process.env.BENCH_PORT ?? 1473);
const DOC = process.env.FIND_DOC ?? "mixed-1500k";
const QUERY = process.env.FIND_QUERY ?? "的";
const OUT = "test-results/find";

test.use(benchUse(PORT));

let server: PreviewServer | null = null;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = await serve(PORT);
});
test.afterAll(async () => {
  await server?.close();
});

const bar = (page: Page) => page.locator(".find-replace-bar");
const count = (page: Page) =>
  bar(page).locator(".find-replace-count").innerText();

/** One timed action: its latencies (to the frame after) and frames. */
async function timed(page: Page, act: () => Promise<void>) {
  await probeStart(page);
  const wall = Date.now();
  await act();
  const got = await probeStop(page);
  return { ...got, wallMs: Date.now() - wall };
}

const summary = (r: { latencies: number[]; frames: number[] }) => ({
  n: r.latencies.length,
  p50: r1(pct(r.latencies, 0.5)),
  p95: r1(pct(r.latencies, 0.95)),
  max: r1(Math.max(0, ...r.latencies)),
  longestFrame: frameStats(r.frames).max,
});

/** Runs in the page: arms a wait for Replace All's click, or undo or
 *  redo's key, timed from that event to the frame that shows it done: no
 *  matches highlighted (Replace All, redo) or some back (undo). */
function arm(name: "replaceAll" | "undo" | "redo") {
  const w = window as unknown as { __done: Promise<number> };
  // The highlights drawn, not the bar's count, which edits leave as it was.
  const label = () =>
    `${document.querySelectorAll('[data-active-tab="true"] .find-match').length} highlights`;
  const done = () => (name === "undo") === /^[1-9]/.test(label());
  w.__done = new Promise((resolve, reject) => {
    const type = name === "replaceAll" ? "click" : "keydown";
    window.addEventListener(
      type,
      async (event) => {
        const start = event.timeStamp;
        while (!done()) {
          if (performance.now() - start > 600_000)
            return reject(new Error(`${name}: still "${label()}"`));
          await new Promise((r) => requestAnimationFrame(r));
        }
        resolve(performance.now() - start);
      },
      { capture: true, once: true },
    );
  });
}

/** Rejects once a renderer process this run started from is gone: WebKit
 *  kills a web process that takes too much memory and starts a fresh one,
 *  and Playwright's page then neither crashes nor answers. */
async function processGone(watch: { on: boolean }): Promise<never> {
  const start = renderers().map((r) => r.pid);
  while (watch.on) {
    await new Promise((r) => setTimeout(r, 2000));
    const now = new Set(renderers().map((r) => r.pid));
    if (watch.on && start.some((pid) => !now.has(pid)))
      throw new Error("the page's process was killed");
  }
  return new Promise<never>(() => {});
}

/** Waits until the count shows the doc's matches settled after an edit. */
async function countIs(page: Page, ok: (text: string) => boolean) {
  await expect
    .poll(async () => ok(await count(page)), { timeout: 600_000 })
    .toBe(true);
}

test(`find: ${DOC} "${QUERY}"`, async ({ page }) => {
  test.setTimeout(60 * 60_000);
  const markdown = mixedMillion(Number(/(\d+)k/.exec(DOC)![1]) * 1000).markdown;
  await page.route("http://asset.localhost/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PNG }),
  );
  await page.addInitScript(installFrameProbe);
  // A renderer that runs out of memory is gone, not slow: said, and the
  // run ends there.
  const crashed = new Promise<never>((_, reject) =>
    page.on("crash", () => reject(new Error("the page's process crashed"))),
  );
  crashed.catch(() => console.log("[find] the page's process crashed"));
  await openApp(page, { settings: { language: "en", newDocumentMode: "tab" } });
  await throttle(page);
  await openDocument(page, `/bench/${DOC}.md`, markdown);
  const results: Record<string, unknown> = {
    engine: ENGINE,
    label: LABEL,
    doc: DOC,
    chars: markdown.length,
    query: QUERY,
  };
  const memAtOpen = rendererMB();
  console.log(`[find] opened, renderer ${memAtOpen} MB`);

  // The bar opened from the menu, to it being on screen.
  const open = await timed(page, async () => {
    await page.evaluate(() => {
      const w = window as unknown as {
        __devEmitTauriEvent: (n: string) => void;
      };
      w.__devEmitTauriEvent("menu-find-replace");
    });
    await expect(bar(page)).toBeVisible();
  });
  results.openBarMs = open.wallMs;
  console.log("[find] bar open");

  // The query typed a key at a time, at a typist's pace.
  const input = bar(page).getByRole("textbox").first();
  await input.focus();
  const typed = await timed(page, async () => {
    for (const ch of QUERY) {
      await page.keyboard.type(ch);
      await page.waitForTimeout(150);
    }
  });
  await countIs(page, (t) => /\d/.test(t));
  console.log("[find] typed");
  results.typeQuery = { ...summary(typed), count: await count(page) };

  // Enter and Shift+Enter in the field: the next and the previous match.
  const next = await timed(page, async () => {
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(120);
    }
  });
  results.next = summary(next);
  const prev = await timed(page, async () => {
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Shift+Enter");
      await page.waitForTimeout(120);
    }
  });
  results.prev = summary(prev);

  await emit(page, "menu-replace");
  await bar(page).getByRole("textbox").nth(1).fill("之");
  const one = await timed(page, async () => {
    for (let i = 0; i < 10; i++) {
      await bar(page).locator(".find-replace-text").nth(0).click();
      await page.waitForTimeout(150);
    }
  });
  results.replaceOne = summary(one);

  // Replace All, then undo and redo as the menu sends them: from the click
  // or the event to the frame whose count shows it done, and the
  // renderer's memory before, at the most, and after a pause.
  const REPEAT = Number(process.env.FIND_REPEAT ?? 3);
  const steps = [
    ...Array.from({ length: REPEAT }, () => ["replaceAll", "undo"] as const),
    ["redo"] as const,
  ].flat();
  const runs: Record<string, Record<string, number>[]> = {};
  for (const [i, name] of steps.entries()) {
    console.log(`[find] ${name}`, JSON.stringify(results));
    // The bar's count stays as the last search left it through an undo:
    // searched again, so Replace All has matches to replace.
    if (name === "replaceAll" && i > 0) {
      await bar(page).getByRole("textbox").first().fill("");
      await bar(page).getByRole("textbox").first().fill(QUERY);
      await countIs(page, (t) => /\d/.test(t));
    }
    const before = rendererMB();
    // FIND_PROFILE=1 (Chromium): a CPU profile of each, into OUT.
    const cdp =
      process.env.FIND_PROFILE && ENGINE === "chromium"
        ? await page.context().newCDPSession(page)
        : null;
    if (cdp) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
      await cdp.send("Profiler.start");
    }
    let ms = 0;
    let run;
    try {
      run = await peakMB(() =>
        timed(page, async () => {
          await page.evaluate(arm, name);
          const watch = { on: true };
          // The click or key and the wait together, raced with the page's
          // process going: a click on a page that never answers again
          // waits forever.
          const act = async () => {
            if (name === "replaceAll")
              await bar(page)
                .locator(".find-replace-text", { hasText: /^Replace All$/ })
                .click();
            else {
              // In the document, where the change was made.
              await page.evaluate(() =>
                (
                  window as unknown as { __pmView: { focus: () => void } }
                ).__pmView.focus(),
              );
              await page.keyboard.press(
                name === "undo" ? "ControlOrMeta+z" : "ControlOrMeta+Shift+z",
              );
            }
            return page.evaluate(
              () => (window as unknown as { __done: Promise<number> }).__done,
            );
          };
          try {
            ms = await Promise.race([crashed, processGone(watch), act()]);
          } finally {
            watch.on = false;
          }
        }),
      );
    } catch (e) {
      // Recorded, and the run ends: the page is gone.
      (runs[name] ??= []).push({ failed: 1, memPeakMB: peakMB.last });
      results[name] = runs[name];
      results.failed = `${name}: ${(e as Error).message}`;
      break;
    }
    if (cdp) {
      const { profile } = await cdp.send("Profiler.stop");
      writeFileSync(
        `${OUT}/${LABEL}-${name}-${i}.cpuprofile`,
        JSON.stringify(profile),
      );
      await cdp.detach();
    }
    await page.waitForTimeout(3000);
    (runs[name] ??= []).push({
      ms: Math.round(ms),
      longestFrame: frameStats(run.result.frames).max,
      memBeforeMB: before,
      memPeakMB: run.peak,
      memAfterMB: rendererMB(),
    });
    results[name] = runs[name];
  }
  results.memOpenMB = memAtOpen;
  console.log(JSON.stringify(results, null, 1));
  writeFileSync(`${OUT}/${LABEL}-${DOC}.json`, JSON.stringify(results));
});
