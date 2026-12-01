import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type Page } from "@playwright/test";
import { mixedDoc } from "./large-docs";
import { pct } from "./probes";

// Startup: navigation to the editor taking a typed character, with no
// documents, one, and a last session of many tabs restored. Asserts nothing.
// Point PERF_BASE_URL at a built frontend that keeps the dev shim for
// numbers close to the app's (a dev server loads every module on its own).
// Env: PERF_RUNS (default 7), PERF_TABS (default 30), PERF_CPU_THROTTLE,
// PERF_LABEL.

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const RUNS = Number(process.env.PERF_RUNS) || 7;
const TABS = Number(process.env.PERF_TABS) || 30;
if (process.env.PERF_BASE_URL) test.use({ baseURL: process.env.PERF_BASE_URL });

const editor = '[data-active-tab="true"] .ProseMirror[contenteditable="true"]';

/** Installed before load: the settings, the files and the session the
 *  window restores, and a watch for the editor's first frame. */
function prepare(args: {
  files: Record<string, string>;
  session: unknown;
  expect: string | null;
}) {
  if (window.top !== window) return;
  const w = window as unknown as Record<string, unknown>;
  localStorage.setItem(
    "catvinci-settings",
    JSON.stringify({
      language: "en",
      languageChosen: true,
      onboardingShown: true,
      newDocumentMode: "tab",
    }),
  );
  w.__devFiles = args.files;
  if (args.session)
    w.__devInvokeResults = { take_pending_window: args.session };
  const marks: Record<string, number> = {};
  w.__startup = marks;
  // The front editor showing the restored document, and the sheets shown.
  const look = () => {
    const el = document.querySelector(
      '[data-active-tab="true"] .ProseMirror[contenteditable="true"]',
    );
    const text = el?.textContent ?? "";
    if (el && (!args.expect || text.includes(args.expect)))
      marks.editor ??= performance.now();
    if (
      document.getElementById("root")?.childElementCount &&
      !document.documentElement.hasAttribute("data-restoring")
    )
      marks.shown ??= performance.now();
    if (marks.editor === undefined || marks.shown === undefined)
      requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  // Editors made.
  marks.editors = 0;
  new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.addedNodes)
        if (n instanceof Element)
          marks.editors += n.matches(".ProseMirror")
            ? 1
            : n.querySelectorAll(".ProseMirror").length;
  }).observe(document, { childList: true, subtree: true });
}

/** One cold start: a new page, so nothing is cached in memory. */
async function start(
  page: Page,
  files: Record<string, string>,
  session: unknown,
  expect: string | null,
) {
  await page.addInitScript(prepare, { files, session, expect });
  await page.goto("/");
  await page.waitForFunction(
    () => {
      const m = (window as unknown as { __startup: Record<string, number> })
        .__startup;
      return m.editor !== undefined && m.shown !== undefined;
    },
    null,
    { timeout: 60_000 },
  );
  // The first character typed: the time it lands in the document.
  const typed = await page.evaluate(async (sel) => {
    const el = document.querySelector<HTMLElement>(sel)!;
    el.focus();
    const at = performance.now();
    document.execCommand("insertText", false, "⁣");
    while (!el.textContent?.includes("⁣"))
      await new Promise((r) => requestAnimationFrame(r));
    return performance.now() - at;
  }, editor);
  await page.waitForTimeout(1500);
  return page.evaluate((typed) => {
    const marks = (window as unknown as { __startup: Record<string, number> })
      .__startup;
    const nav = performance.getEntriesByType(
      "navigation",
    )[0] as PerformanceNavigationTiming;
    const scripts = performance
      .getEntriesByType("resource")
      .filter((e) => /\.(js|ts|tsx)(\?|$)/.test(e.name))
      .filter((e) => e.startTime < marks.editor) as PerformanceResourceTiming[];
    return {
      domContentLoaded: nav.domContentLoadedEventEnd,
      editor: marks.editor,
      shown: marks.shown,
      ready: Math.max(marks.editor, marks.shown),
      editors: marks.editors,
      typed,
      scriptsBeforeEditor: scripts.length,
      scriptKBBeforeEditor: Math.round(
        scripts.reduce((n, e) => n + (e.encodedBodySize || 0), 0) / 1024,
      ),
    };
  }, typed);
}

const smallDoc = (i: number) =>
  `# Note ${i}\n\n${"A paragraph of a restored note. ".repeat(40)}\n\n## Part\n\n- one\n- two\n`;

const scenarios: {
  name: string;
  files: () => Record<string, string>;
  expect: string | null;
}[] = [
  { name: "blank", files: () => ({}), expect: null },
  {
    name: "one-doc",
    files: () => ({ "/bench/note-0.md": smallDoc(0) }),
    expect: "Note 0",
  },
  {
    name: `restore-${TABS}-tabs`,
    // The front one small, one long one among the rest.
    files: () =>
      Object.fromEntries(
        Array.from({ length: TABS }, (_, i) => [
          `/bench/note-${i}.md`,
          i === TABS - 1 ? mixedDoc("zh", 1000).markdown : smallDoc(i),
        ]),
      ),
    expect: "Note 0",
  },
];

for (const s of scenarios) {
  test(`startup: ${s.name}`, async ({ browser, browserName }) => {
    test.setTimeout(20 * 60_000);
    const files = s.files();
    const paths = Object.keys(files);
    const session = paths.length ? { paths } : null;
    const runs: Awaited<ReturnType<typeof start>>[] = [];
    // A first run fills the HTTP cache, as an installed app's files are on
    // disk; it isn't counted.
    for (let i = 0; i <= RUNS; i++) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const slow = Number(process.env.PERF_CPU_THROTTLE);
      if (slow > 1 && browserName === "chromium") {
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
      }
      const r = await start(page, files, session, s.expect);
      if (i > 0) runs.push(r);
      await context.close();
    }
    const med = (key: keyof (typeof runs)[number]) =>
      Math.round(
        pct(
          runs.map((r) => Number(r[key] ?? 0)),
          0.5,
        ),
      );
    const result = {
      scenario: s.name,
      engine: browserName,
      throttle: Number(process.env.PERF_CPU_THROTTLE) || 1,
      runs: runs.length,
      domContentLoadedMs: med("domContentLoaded"),
      editorMs: med("editor"),
      shownMs: med("shown"),
      readyMs: med("ready"),
      editorsMade: med("editors"),
      typedMs: med("typed"),
      scriptsBeforeEditor: med("scriptsBeforeEditor"),
      scriptKBBeforeEditor: med("scriptKBBeforeEditor"),
      all: runs.map((r) => Math.round(r.ready)),
    };
    console.log(JSON.stringify(result));
    const out = join(
      root,
      "test-results",
      "perf",
      process.env.PERF_LABEL ?? "",
    );
    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(out, `startup-${s.name}-${browserName}.json`),
      JSON.stringify(result, null, 2),
    );
  });
}
