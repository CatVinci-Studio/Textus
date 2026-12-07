import { mkdirSync, writeFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import type { PreviewServer } from "vite";
import { openApp } from "../../e2e/helpers";
import { benchUse, ENGINE, LABEL, PNG, serve, throttle } from "./bench-page";
import {
  folderSearch,
  openLarge,
  scrollDocument,
  scrollTree,
  type SpeedDriver,
} from "./speed-scenarios";

/**
 * The speed benchmarks in Playwright's engines: wheeling through a long
 * document and through the file tree of a large folder (the frames
 * meanwhile), opening a file of 750,000 characters (until it shows and
 * until it is calm), and typing into the folder search (each key to its
 * frame, the hits after the last key). Real input: Playwright's wheel and
 * keyboard. The macOS app's WebKit: bench/webkit/speed.run.ts. Measures,
 * asserts nothing; not CI. Runs the bench build
 * (`node scripts/bench-engine-build.mjs`).
 * Env: BENCH_ENGINE (webkit|chromium), BENCH_CPU (Chromium throttle; 4 also
 * caps the heap at 1 GB), BENCH_LABEL, SPEED_SCENARIOS
 * (scroll,tree,open,search), SPEED_CHARS (1000000), SPEED_OPEN_CHARS
 * (750000), SPEED_FILES (3000), SPEED_EVENTS (300).
 */

const PORT = Number(process.env.BENCH_PORT ?? 1475);
const OUT = "test-results/speed";
const env = (name: string, fallback: number) =>
  Number(process.env[name] ?? fallback);
const PICKED = (process.env.SPEED_SCENARIOS ?? "scroll,tree,open,search").split(
  ",",
);

test.use(benchUse(PORT));

let server: PreviewServer | null = null;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = await serve(PORT);
});
test.afterAll(async () => {
  await server?.close();
});

const driverOf = (page: Page): SpeedDriver => ({
  evaluate: (fn, arg) => page.evaluate(fn as never, arg as never),
  async wheel(x, y, dy) {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, dy);
  },
  key: (text) => page.keyboard.type(text),
});

const SCENARIOS = {
  scroll: (d: SpeedDriver) =>
    scrollDocument(d, {
      chars: env("SPEED_CHARS", 1_000_000),
      events: env("SPEED_EVENTS", 300),
    }),
  tree: (d: SpeedDriver) =>
    scrollTree(d, {
      files: env("SPEED_FILES", 3000),
      events: env("SPEED_EVENTS", 300),
    }),
  open: (d: SpeedDriver) =>
    openLarge(d, { chars: env("SPEED_OPEN_CHARS", 750_000) }),
  search: (d: SpeedDriver) =>
    folderSearch(d, { files: 500, chars: 2000, query: "fieldwork 4" }),
};

for (const [name, run] of Object.entries(SCENARIOS))
  test(`speed: ${name}`, async ({ page }) => {
    test.skip(!PICKED.includes(name), "not in SPEED_SCENARIOS");
    test.setTimeout(30 * 60_000);
    await page.route("http://asset.localhost/**", (route) =>
      route.fulfill({ contentType: "image/png", body: PNG }),
    );
    await openApp(page, {
      settings: { language: "en", newDocumentMode: "tab" },
    });
    await throttle(page);
    const result = await run(driverOf(page));
    const line = { name, engine: ENGINE, label: LABEL, ...result };
    console.log(JSON.stringify(line));
    writeFileSync(`${OUT}/${LABEL}-${name}.json`, JSON.stringify(line));
  });
