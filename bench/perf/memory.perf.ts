import { mkdirSync, writeFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import type { PreviewServer } from "vite";
import { openApp } from "../../e2e/helpers";
import {
  benchUse,
  ENGINE,
  LABEL,
  PNG,
  renderers,
  serve,
  throttle,
} from "./bench-page";
import { watchEditors } from "./memory-probe";
import {
  mixedSession,
  replaceAllCycles,
  tabChurn,
  type Driver,
} from "./memory-scenarios";

/**
 * The memory benchmarks in Playwright's engines: Replace All cycles on one
 * large document, 50 tabs opened and closed, and a writer's mixed session
 * (memory-scenarios.ts), each sampled after its steps - the renderer's
 * resident memory, Chromium's JS heap after a collection, and the app's own
 * table of what it holds. The macOS app's WebKit: bench/webkit/memory.run.ts.
 * Measures, asserts nothing; not CI. Runs the bench build
 * (`node scripts/bench-engine-build.mjs`).
 * Env: BENCH_ENGINE (webkit|chromium), BENCH_CPU (Chromium throttle; 4 also
 * caps the heap at 1 GB), BENCH_LABEL, MEM_SCENARIOS (replace,tabs,session),
 * MEM_CHARS (1000000), MEM_CYCLES (8), MEM_TABS (50), MEM_TAB_CHARS
 * (100000), MEM_SESSION_CHARS (300000), MEM_ROUNDS (6).
 */

const PORT = Number(process.env.BENCH_PORT ?? 1474);
const OUT = "test-results/memory";
const env = (name: string, fallback: number) =>
  Number(process.env[name] ?? fallback);
const PICKED = (process.env.MEM_SCENARIOS ?? "replace,tabs,session").split(",");

test.use(benchUse(PORT));

let server: PreviewServer | null = null;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = await serve(PORT);
});
test.afterAll(async () => {
  await server?.close();
});

/** The renderers started since `since` (ms): this test's page's. Playwright
 *  reuses one browser for the file's tests, and its WebKit starts each
 *  page's process from launchd, so the process is told by when it started
 *  (another WebKit page started meanwhile would be counted too). */
const pageProcesses = (since: number) =>
  ENGINE === "chromium"
    ? renderers()
    : renderers(Infinity).filter(
        (r) => r.age <= (Date.now() - since) / 1000 + 2,
      );

async function driverOf(page: Page, since: number): Promise<Driver> {
  const cdp =
    ENGINE === "chromium" ? await page.context().newCDPSession(page) : null;
  return {
    evaluate: (fn, arg) => page.evaluate(fn as never, arg as never),
    async process() {
      const heap = await cdp?.send("Runtime.getHeapUsage");
      return {
        residentMB: Math.round(
          pageProcesses(since).reduce((kb, r) => kb + r.rss, 0) / 1024,
        ),
        heapMB: heap && Math.round(heap.usedSize / 1048576),
      };
    },
    async collectGarbage() {
      await cdp?.send("HeapProfiler.collectGarbage");
    },
  };
}

const SCENARIOS = {
  replace: (d: Driver) =>
    replaceAllCycles(d, {
      chars: env("MEM_CHARS", 1_000_000),
      cycles: env("MEM_CYCLES", 8),
    }),
  tabs: (d: Driver) =>
    tabChurn(d, {
      chars: env("MEM_TAB_CHARS", 100_000),
      tabs: env("MEM_TABS", 50),
    }),
  session: (d: Driver) =>
    mixedSession(d, {
      chars: env("MEM_SESSION_CHARS", 300_000),
      rounds: env("MEM_ROUNDS", 6),
    }),
};

for (const [name, run] of Object.entries(SCENARIOS))
  test(`memory: ${name}`, async ({ page }) => {
    test.skip(!PICKED.includes(name), "not in MEM_SCENARIOS");
    test.setTimeout(60 * 60_000);
    const since = Date.now() - 5000;
    await page.route("http://asset.localhost/**", (route) =>
      route.fulfill({ contentType: "image/png", body: PNG }),
    );
    await page.addInitScript(watchEditors);
    await openApp(page, {
      settings: { language: "en", newDocumentMode: "tab" },
    });
    await throttle(page);
    const result = await run(await driverOf(page, since));
    const line = { name, engine: ENGINE, label: LABEL, ...result };
    console.log(JSON.stringify(line));
    writeFileSync(`${OUT}/${LABEL}-${name}.json`, JSON.stringify(line));
  });
