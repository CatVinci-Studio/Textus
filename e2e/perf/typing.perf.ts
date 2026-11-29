import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  devices,
  expect,
  test,
  type CDPSession,
  type Page,
} from "@playwright/test";
import { preview, type PreviewServer } from "vite";
import { emit, openApp } from "../helpers";
import { mixedMillion } from "./mixed-doc";
import { placeCaret, type Place } from "./typing-places";
import { installTypingProbe, type TypingProbe } from "./typing-probe";
import {
  summarise,
  table,
  type CaseRun,
  type CaseSummary,
} from "./typing-report";

/**
 * Typing in very large documents: per key, from the key's event to the
 * frame that shows it, in every place and mode a writer types in. The app
 * is the production build (`node scripts/bench-engine-build.mjs`), served
 * here. Measures, asserts nothing; not CI. `npm run bench:typing`.
 * Env: TYPING_ENGINE (chromium|webkit), TYPING_CPU (Chromium throttle; 4
 * also caps the JS heap at 1 GB), TYPING_DOCS (xiyouji, shuihu, sidamingzhu,
 * mixed-1000k, mixed-300k, mixed-100k), TYPING_KEYS (300), TYPING_CASES, TYPING_LABEL.
 */

const ENGINE = (process.env.TYPING_ENGINE ?? "chromium") as
  "chromium" | "webkit";
const CPU = Number(process.env.TYPING_CPU ?? 1);
const KEYS = Number(process.env.TYPING_KEYS ?? 300);
const DOCS = (process.env.TYPING_DOCS ?? "mixed-1000k").split(",");
const ONLY = process.env.TYPING_CASES?.split(",");
const LABEL = process.env.TYPING_LABEL ?? "";
/** Cases whose run is CPU-profiled (Chromium), into OUT as .cpuprofile. */
const PROFILE = process.env.TYPING_PROFILE?.split(",");
const DIST = process.env.BENCH_DIST ?? "node_modules/.cache/engine-bench-dist";
const PORT = Number(process.env.BENCH_PORT ?? 1471);
const OUT = "test-results/typing";
const XIYOUJI =
  process.env.TYPING_XIYOUJI ??
  "/Volumes/Extend1/Projects/Textus/software/testcases/xiyouji/西游记（全本）.md";

test.use({
  ...(ENGINE === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"]),
  browserName: ENGINE,
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  baseURL: `http://localhost:${PORT}`,
  launchOptions:
    ENGINE === "chromium" && CPU > 1
      ? { args: ["--js-flags=--max-old-space-size=1024"] }
      : {},
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFklEQVR42mP8z8DwnwEJMDGgAeIEAKrBAgEB5w3qAAAAAElFTkSuQmCC",
  "base64",
);
const TEXT = "the quick brown fox jumps over the lazy dog ";

/** Real books (TYPING_BOOKS, a folder) by name, or a generated document. */
const BOOKS =
  process.env.TYPING_BOOKS ??
  "/Volumes/Extend1/Projects/Textus/software/testcases";
const BOOK_FILES: Record<string, string> = {
  xiyouji: XIYOUJI,
  shuihu: `${BOOKS}/sidamingzhu/水浒传（全本）.md`,
  sidamingzhu: `${BOOKS}/sidamingzhu/四大名著（全本）.md`,
};

function loadDoc(name: string): { path: string; markdown: string } {
  const book = BOOK_FILES[name];
  if (book)
    return { path: `/bench/${name}.md`, markdown: readFileSync(book, "utf8") };
  const k = Number(/mixed-(\d+)k/.exec(name)?.[1]);
  return {
    path: `/bench/${name}.md`,
    markdown: mixedMillion(k * 1000).markdown,
  };
}

const probe = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __typing: TypingProbe }).__typing.pending,
  );

async function metrics(cdp: CDPSession | null) {
  if (!cdp) return null;
  const { metrics } = (await cdp.send("Performance.getMetrics")) as {
    metrics: { name: string; value: number }[];
  };
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}

/** Runs `act` with the probe on and collects what it saw. */
async function measured(
  page: Page,
  cdp: CDPSession | null,
  name: string,
  act: () => Promise<number[]>,
  on: "keydown" | "beforeinput" = "keydown",
): Promise<CaseRun> {
  await page.evaluate((on) => {
    const t = (window as unknown as { __typing: TypingProbe }).__typing;
    t.instrument();
    t.reset();
    t.on_ = on;
    t.on = true;
  }, on);
  const profile = cdp && PROFILE?.some((p) => name.startsWith(p));
  if (profile) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
  }
  const before = await metrics(cdp);
  const sentAt = await act();
  await probe(page);
  await page.waitForTimeout(300);
  const after = await metrics(cdp);
  if (profile) {
    const { profile: data } = await cdp.send("Profiler.stop");
    const file = [ENGINE, `cpu${CPU}`, LABEL, name.replace(/[^a-z0-9]+/gi, "-")]
      .filter(Boolean)
      .join("-");
    writeFileSync(`${OUT}/${file}.cpuprofile`, JSON.stringify(data));
  }
  const got = await page.evaluate(() => {
    const t = (window as unknown as { __typing: TypingProbe }).__typing;
    t.on = false;
    return {
      samples: [...t.samples],
      commits: t.commits,
      mutations: t.mutations,
      longTasks: t.longTasks.map((l) => l.duration),
      eventTiming: [...t.eventTiming],
      byPlugin: JSON.parse(JSON.stringify(t.byPlugin)),
    };
  });
  const cdpDelta =
    before && after
      ? Object.fromEntries(
          Object.keys(after).map((k) => [k, after[k] - (before[k] ?? 0)]),
        )
      : null;
  return { name, keys: sentAt.length, sentAt, cdp: cdpDelta, ...got };
}

/** Presses `keys` on a fixed schedule, `every` ms apart (a typist doesn't
 *  wait for the screen); returns when each was sent. */
async function pace(
  page: Page,
  keys: string[],
  every: number | ((i: number) => number),
) {
  const sent: number[] = [];
  let next = Date.now();
  for (let i = 0; i < keys.length; i++) {
    const wait = next - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    sent.push(Date.now());
    await page.keyboard.press(keys[i]);
    next += typeof every === "number" ? every : every(i);
  }
  return sent;
}

const chars = (n: number) =>
  Array.from({ length: n }, (_, i) => TEXT[i % TEXT.length]).map((c) =>
    c === " " ? "Space" : c,
  );
/** A writer's rhythm: words at 14 keys a second, a pause after each (250-600 ms), now and then a longer one. */
const rhythm = (i: number) =>
  TEXT[i % TEXT.length] === " "
    ? i % 7 === 0
      ? 1200
      : 250 + ((i * 37) % 350)
    : 71;

async function at(page: Page, where: Place) {
  const r = await page.evaluate(placeCaret, where);
  if (!r) throw new Error(`skip: no ${where}`);
  await page.waitForTimeout(800);
  return r;
}

/** The caret in the middle of the active CodeMirror (source mode). */
async function sourceCaret(page: Page) {
  await page.evaluate(() => {
    const el = document.querySelector(
      '[data-active-tab="true"] .cm-content',
    ) as HTMLElement;
    const CM = (
      globalThis as unknown as {
        __benchCM: { EditorView: { findFromDOM: (e: Element) => any } };
      }
    ).__benchCM;
    const view = CM.EditorView.findFromDOM(el);
    const line = view.state.doc.line(Math.floor(view.state.doc.lines / 2));
    view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true });
    view.focus();
  });
  await page.waitForTimeout(800);
}

async function openDocument(
  page: Page,
  doc: { path: string; markdown: string },
  waitReady = true,
) {
  await page.evaluate(({ path, markdown }) => {
    const w = window as unknown as Record<string, unknown> & {
      __devEmitTauriEvent: (name: string, payload: unknown) => void;
    };
    w.__devFiles = { ...(w.__devFiles as object), [path]: markdown };
    w.__devEmitTauriEvent("tauri://drag-drop", {
      paths: [path],
      position: { x: 0, y: 0 },
    });
  }, doc);
  const first = doc.markdown.split("\n")[0].replace(/^#+ /, "");
  await expect(
    page.locator('[data-active-tab="true"] .ProseMirror').first(),
  ).toContainText(first, { timeout: 120_000 });
  if (waitReady) await page.waitForTimeout(ENGINE === "webkit" ? 6000 : 4000);
}

type Case = {
  name: string;
  run: (page: Page, cdp: CDPSession | null) => Promise<CaseRun>;
};

const keyCase = (
  name: string,
  where: Place | null,
  every: number | ((i: number) => number),
  n = KEYS,
): Case => ({
  name,
  run: async (page, cdp) => {
    if (where) await at(page, where);
    return measured(page, cdp, name, () => pace(page, chars(n), every));
  },
});

const PLACES: Place[] = [
  "start",
  "middle",
  "end",
  "long-paragraph",
  "list-item",
  "table-cell",
  "code-block",
  "after-math",
];

const CASES: Case[] = [
  ...PLACES.map((p) => keyCase(`${p} 14/s`, p, 71)),
  keyCase("middle 8/s", "middle", 125),
  keyCase("middle rhythm", "middle", rhythm),
  // TYPING_PACES=71,100,125: the same place at other paces (ms a key).
  ...(process.env.TYPING_PACES?.split(",") ?? []).map((ms) =>
    keyCase(`middle every ${ms} ms`, "middle", Number(ms)),
  ),
  {
    name: "enter",
    run: async (page, cdp) => {
      await at(page, "middle");
      return measured(page, cdp, "enter", () =>
        pace(page, Array(30).fill("Enter"), 250),
      );
    },
  },
  {
    name: "backspace held",
    run: async (page, cdp) => {
      await at(page, "middle");
      await pace(page, chars(90), 20);
      await page.waitForTimeout(1000);
      return measured(page, cdp, "backspace held", () =>
        pace(page, Array(90).fill("Backspace"), 33),
      );
    },
  },
  {
    name: "paste 2000",
    run: async (page, cdp) => {
      await at(page, "middle");
      const run = await measured(
        page,
        cdp,
        "paste 2000",
        async () => {
          for (let i = 0; i < 10; i++) {
            await page.evaluate(
              (text) => {
                const ed = document.querySelector(
                  '[data-active-tab="true"] .ProseMirror',
                ) as HTMLElement;
                const data = new DataTransfer();
                data.setData("text/plain", text);
                ed.dispatchEvent(
                  new InputEvent("beforeinput", {
                    inputType: "insertFromPaste",
                    bubbles: true,
                  }),
                );
                ed.dispatchEvent(
                  new ClipboardEvent("paste", {
                    clipboardData: data,
                    bubbles: true,
                    cancelable: true,
                  }),
                );
              },
              `${TEXT.repeat(30)}\n\n${"粘贴的中文段落，".repeat(80)}`.slice(
                0,
                2000,
              ),
            );
            await probe(page);
            await page.waitForTimeout(500);
          }
          return [];
        },
        "beforeinput",
      );
      return run;
    },
  },
  {
    name: "undo/redo",
    run: async (page, cdp) => {
      await at(page, "middle");
      await pace(page, chars(40), 300);
      await page.waitForTimeout(800);
      return measured(page, cdp, "undo/redo", () =>
        pace(
          page,
          [
            ...Array(15).fill("ControlOrMeta+z"),
            ...Array(15).fill("ControlOrMeta+Shift+z"),
          ],
          200,
        ),
      );
    },
  },
  {
    name: "select-all, type, undo",
    run: async (page, cdp) => {
      await at(page, "middle");
      return measured(page, cdp, "select-all, type, undo", async () => {
        const sent: number[] = [];
        for (let i = 0; i < 4; i++)
          for (const key of ["ControlOrMeta+a", "x", "ControlOrMeta+z"]) {
            sent.push(Date.now());
            await page.keyboard.press(key);
            await probe(page);
            await page.waitForTimeout(1500);
          }
        return sent;
      });
    },
  },
  {
    name: "save while typing",
    run: async (page, cdp) => {
      await at(page, "middle");
      return measured(page, cdp, "save while typing", async () => {
        const save = setInterval(
          () => void emit(page, "menu-save-file").catch(() => {}),
          2000,
        );
        try {
          return await pace(page, chars(KEYS), 125);
        } finally {
          clearInterval(save);
        }
      });
    },
  },
  {
    name: "outline open",
    run: async (page, cdp) => {
      await page.locator('[data-rail-id="outline"]').click();
      await page.waitForTimeout(1500);
      await at(page, "middle");
      const r = await measured(page, cdp, "outline open", () =>
        pace(page, chars(KEYS), rhythm),
      );
      await page.locator('[data-rail-id="outline"]').click();
      return r;
    },
  },
  {
    name: "source mode",
    run: async (page, cdp) => {
      await emit(page, "menu-toggle-source-mode");
      await page.waitForSelector('[data-active-tab="true"] .cm-content');
      await page.waitForTimeout(2000);
      await sourceCaret(page);
      return measured(page, cdp, "source mode", () =>
        pace(page, chars(KEYS), rhythm),
      );
    },
  },
  {
    name: "source and preview",
    run: async (page, cdp) => {
      await emit(page, "menu-toggle-split-view");
      await page.waitForTimeout(4000);
      await sourceCaret(page);
      const r = await measured(page, cdp, "source and preview", () =>
        pace(page, chars(KEYS), rhythm),
      );
      await emit(page, "menu-view-mode-default");
      await page.waitForSelector('[data-active-tab="true"] .ProseMirror');
      await page.waitForTimeout(3000);
      return r;
    },
  },
];

/** Chromium's input method: pinyin typed into a composition, then the
 *  character committed, every update and the commit measured. */
const IME: Case = {
  name: "ime pinyin",
  run: async (page, cdp) => {
    await at(page, "middle");
    return measured(
      page,
      cdp,
      "ime pinyin",
      async () => {
        for (let i = 0; i < Math.round(KEYS / 6); i++) {
          for (const text of ["z", "zh", "zho", "zhon", "zhong"]) {
            await cdp!.send("Input.imeSetComposition", {
              text,
              selectionStart: text.length,
              selectionEnd: text.length,
            });
            await page.waitForTimeout(71);
          }
          await cdp!.send("Input.insertText", { text: "中" });
          await page.waitForTimeout(150);
        }
        return [];
      },
      "beforeinput",
    );
  },
};

let server: PreviewServer | null = null;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = await preview({
    configFile: false,
    logLevel: "warn",
    build: { outDir: DIST },
    preview: { port: PORT, strictPort: true },
  });
});
test.afterAll(async () => {
  await server?.close();
});

const want = (name: string) => !ONLY || ONLY.some((o) => name.startsWith(o));

for (const name of DOCS) {
  test(`typing: ${name}`, async ({ page }) => {
    test.setTimeout(90 * 60_000);
    const doc = loadDoc(name);
    await page.route("http://asset.localhost/**", (route) =>
      route.fulfill({ contentType: "image/png", body: PNG }),
    );
    await page.addInitScript(installTypingProbe, true);
    await openApp(page, {
      settings: { language: "en", newDocumentMode: "tab" },
    });
    const cdp =
      ENGINE === "chromium" ? await page.context().newCDPSession(page) : null;
    if (cdp) {
      await cdp.send("Performance.enable", { timeDomain: "timeTicks" });
      if (CPU > 1)
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
    }
    const results: CaseSummary[] = [];
    const keep = (run: CaseRun) => {
      const s = summarise(run);
      results.push(s);
      console.log(
        `${name} ${s.name}: p50 ${s.p50} p95 ${s.p95} max ${s.max} (>16.7 ${s.over16}%, >33 ${s.over33}%, >100 ${s.over100}%)`,
      );
    };
    // Typed into while it is still drawing: the caret at the start as soon
    // as the text shows.
    await openDocument(page, doc, false);
    if (want("after open")) {
      await page.evaluate(placeCaret, "start" as Place);
      keep(
        await measured(page, cdp, "after open 14/s", () =>
          pace(page, chars(120), 71),
        ),
      );
    }
    await page.waitForTimeout(ENGINE === "webkit" ? 6000 : 4000);
    // TYPING_NOSPELL=1: the editor without the browser's spell check.
    if (process.env.TYPING_NOSPELL)
      await page.evaluate(() =>
        document
          .querySelectorAll(".ProseMirror")
          .forEach((e) => e.setAttribute("spellcheck", "false")),
      );
    for (const c of [
      ...CASES.slice(0, 10),
      ...(cdp ? [IME] : []),
      ...CASES.slice(10),
    ])
      if (want(c.name))
        try {
          keep(await c.run(page, cdp));
        } catch (e) {
          if (!String(e).includes("skip:")) throw e;
          console.log(`${name} ${c.name}: ${String(e)}`);
        }
    if (want("split")) {
      // Beside another large document: a second copy opened into a second
      // island, typed into there, the first one still open on the left.
      await emit(page, "menu-split-right");
      await expect(page.locator("section.island")).toHaveCount(2, {
        timeout: 60_000,
      });
      await openDocument(page, {
        ...doc,
        path: doc.path.replace(".md", "-2.md"),
      });
      keep(await keyCase("split 14/s", "middle", 71).run(page, cdp));
    }
    console.log(`\n${ENGINE} cpu x${CPU} ${name}\n${table(results)}\n`);
    const file = [ENGINE, `cpu${CPU}`, LABEL, name].filter(Boolean).join("-");
    writeFileSync(
      `${OUT}/${file}.json`,
      JSON.stringify(
        {
          engine: ENGINE,
          cpu: CPU,
          doc: name,
          chars: doc.markdown.length,
          results,
        },
        null,
        2,
      ),
    );
  });
}
