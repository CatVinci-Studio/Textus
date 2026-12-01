import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type Page } from "@playwright/test";
import { openApp } from "../helpers";
import { mixedDoc, type LargeDoc } from "./large-docs";
import { installProbes, openDoc, pct, type BenchWindow } from "./probes";

// Opening: a large document dropped on the window (to its first heading
// drawn, and to no long task for a second), the longest task meanwhile,
// switching back to it from a small tab (until drawn, then the longest
// stall in the next 3 s), and many files dropped at once.
// Each a fresh page; asserts nothing. Env: PERF_DOCS, PERF_RUNS (default 5),
// PERF_CPU_THROTTLE, PERF_LABEL.

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
if (process.env.PERF_BASE_URL) test.use({ baseURL: process.env.PERF_BASE_URL });
const RUNS = Number(process.env.PERF_RUNS) || 5;
const only = process.env.PERF_DOCS?.split(",").map((s) => s.trim());

// zh-8k is 1.2 MB of UTF-8, zh-20k 3.1 MB, en-20k 2.6 MB.
const docs: LargeDoc[] = [
  mixedDoc("zh", 8000),
  mixedDoc("zh", 20000),
  mixedDoc("en", 20000),
].filter((d) => !only || only.includes(d.name));

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAAJRU5ErkJggg==",
  "base64",
);

async function fresh(page: Page, browserName: string) {
  await page.route("http://asset.localhost/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PNG }),
  );
  await page.addInitScript(installProbes);
  const slow = Number(process.env.PERF_CPU_THROTTLE);
  if (slow > 1 && browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
  }
  await openApp(page, { settings: { language: "en", newDocumentMode: "tab" } });
}

/** Ctrl+Tab from a small tab back to the large one: until it is drawn. */
async function switchBack(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & {
      __devEmitTauriEvent: (name: string, payload: unknown) => void;
    };
    (w.__devFiles as Record<string, string>)["/bench/small.md"] =
      "# Small\n\nA short note.\n";
    w.__devEmitTauriEvent("tauri://drag-drop", {
      paths: ["/bench/small.md"],
      position: { x: 0, y: 0 },
    });
  });
  await page.waitForFunction(() =>
    document
      .querySelector('[data-active-tab="true"] .ProseMirror')
      ?.textContent?.includes("A short note."),
  );
  await page.waitForTimeout(500);
  return page.evaluate(async () => {
    const start = performance.now();
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        bubbles: true,
      }),
    );
    const back = () =>
      !document
        .querySelector('[data-active-tab="true"] .ProseMirror')
        ?.textContent?.includes("A short note.");
    while (!back() && performance.now() - start < 5000)
      await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    const shown = performance.now() - start;
    // Then the longest the page doesn't answer for, in the next 3 s: what
    // a keystroke right after the switch would wait for.
    let last = performance.now();
    let stall = 0;
    const until = last + 3000;
    while (performance.now() < until) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      stall = Math.max(stall, now - last);
      last = now;
    }
    return { shown, stall };
  });
}

function save(name: string, result: object) {
  console.log(JSON.stringify(result));
  const out = join(root, "test-results", "perf", process.env.PERF_LABEL ?? "");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${name}.json`), JSON.stringify(result, null, 2));
}

for (const doc of docs) {
  test(`open: ${doc.name}`, async ({ browser, browserName }) => {
    test.setTimeout(30 * 60_000);
    const runs: Record<string, number>[] = [];
    for (let i = 0; i < RUNS; i++) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await fresh(page, browserName);
      const opened = await openDoc(page, doc, `/bench/${doc.name}.md`);
      const longest = await page.evaluate(() =>
        Math.max(
          0,
          ...(window as unknown as BenchWindow).__bench.longTasks.map(
            (t) => t.duration,
          ),
        ),
      );
      const tab = await switchBack(page);
      runs.push({
        visible: opened.visible,
        ready: opened.ready,
        longest,
        tab: tab.shown,
        stall: tab.stall,
      });
      await context.close();
    }
    const med = (k: string) =>
      Math.round(
        pct(
          runs.map((r) => r[k]),
          0.5,
        ),
      );
    save(`open-${doc.name}-${browserName}`, {
      doc: doc.name,
      bytes: Buffer.byteLength(doc.markdown),
      engine: browserName,
      throttle: Number(process.env.PERF_CPU_THROTTLE) || 1,
      runs: RUNS,
      visibleMs: med("visible"),
      readyMs: med("ready"),
      longestTaskMs: med("longest"),
      tabSwitchMs: med("tab"),
      stallAfterSwitchMs: med("stall"),
      all: runs.map((r) => Math.round(r.visible)),
    });
  });
}

test("open: 30 files at once", async ({ browser, browserName }) => {
  test.setTimeout(30 * 60_000);
  const files = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [
      `/bench/many-${i}.md`,
      `# Many ${i}\n\n${"Some text in a note. ".repeat(200)}\n`,
    ]),
  );
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await fresh(page, browserName);
    times.push(
      await page.evaluate(async (files) => {
        const w = window as unknown as Record<string, unknown> & {
          __devEmitTauriEvent: (name: string, payload: unknown) => void;
        };
        w.__devFiles = files;
        const start = performance.now();
        w.__devEmitTauriEvent("tauri://drag-drop", {
          paths: Object.keys(files),
          position: { x: 0, y: 0 },
        });
        const tabs = () =>
          document.querySelectorAll('[role="tab"][data-tab-id]').length ||
          document.querySelectorAll('[role="tab"]').length;
        while (tabs() < 30 && performance.now() - start < 20_000)
          await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        return performance.now() - start;
      }, files),
    );
    await context.close();
  }
  save(`open-many-${browserName}`, {
    files: 30,
    engine: browserName,
    throttle: Number(process.env.PERF_CPU_THROTTLE) || 1,
    runs: RUNS,
    allTabsMs: Math.round(pct(times, 0.5)),
    all: times.map(Math.round),
  });
});
