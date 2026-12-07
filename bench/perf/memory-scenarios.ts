import { mixedMillion } from "./mixed-doc";
import { pageMemory, type PageMemory } from "./memory-probe";
import {
  closeTab,
  menu,
  openDoc,
  replaceAll,
  scrollThrough,
  typeInMiddle,
} from "../../e2e/session-actions";

// The memory benchmarks' scenarios, written once for any driver:
// Playwright's WebKit and Chromium (memory.perf.ts) and the real WebKit
// runner (bench/webkit/memory.run.ts). Each takes samples after its steps:
// the page process's memory as the OS counts it, and what the page holds
// (memory-probe.ts) - so a climb in the first can be traced in the second.

export interface Driver {
  /** Runs a page function, as `page.evaluate` does. */
  evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<Awaited<R>>;
  /** The page's process: resident MB, and the footprint and thread count
   *  where the driver can read them. */
  process(): Promise<{
    residentMB: number;
    /** The JS heap in use, where the engine says it exactly (CDP). */
    heapMB?: number;
    footprintMB?: number;
    threads?: number;
  }>;
  /** A garbage collection where the engine allows one (Chromium's CDP). */
  collectGarbage(): Promise<void>;
}

export interface Sample {
  phase: string;
  residentMB: number;
  footprintMB?: number;
  threads?: number;
  heapMB: number | null;
  dom: number;
  editors: number;
  /** Characters of document in the live editors. */
  editorChars: number;
  history: { events: number; replacements: number; chars: number };
  /** The app's holders that hold anything. */
  holders: PageMemory["holders"];
}

/** Idle this long before a sample: what the engine gives back by then. */
const SETTLE_MS = 3000;

async function sample(driver: Driver, phase: string): Promise<Sample> {
  // Measured over: the process let rest before it is sampled.
  await driver.evaluate(
    (ms) => new Promise((r) => setTimeout(r, ms)),
    SETTLE_MS,
  );
  await driver.collectGarbage();
  const page = await driver.evaluate(pageMemory, undefined);
  const process = await driver.process();
  const history = { events: 0, replacements: 0, chars: 0 };
  for (const editor of page.editors)
    if (editor.history) {
      history.events += editor.history.events;
      history.replacements += editor.history.replacements;
      history.chars += editor.history.chars;
    }
  const holders = Object.fromEntries(
    Object.entries(page.holders).filter(([, size]) => size.entries > 0),
  );
  const row: Sample = {
    phase,
    ...process,
    heapMB: process.heapMB ?? page.heapMB,
    dom: page.dom,
    editors: page.editors.length,
    editorChars: page.editors.reduce((sum, e) => sum + e.size, 0),
    history,
    holders,
  };
  console.log(
    `[memory] ${phase}: ${process.footprintMB ?? process.residentMB} MB, history ${history.replacements} replacements`,
  );
  return row;
}

/** The window's first document, kept: the ones a scenario opens after it
 *  come as tabs of their own, and closing them leaves it. */
const keep = (driver: Driver) =>
  driver.evaluate(openDoc, {
    path: "/bench/kept.md",
    markdown: "# Kept\n\nThe document the window keeps.",
  });

/** A document of about `chars` characters whose first line is its own. */
const doc = (title: string, chars: number) =>
  `# ${title}\n\n${mixedMillion(chars).markdown}`;

/** Replace All, undo, redo and Replace All back, `cycles` times, on one
 *  document: each cycle leaves two Replace All events in the history. */
export async function replaceAllCycles(
  driver: Driver,
  { chars, cycles }: { chars: number; cycles: number },
) {
  const markdown = doc("Replace All cycles", chars);
  await keep(driver);
  await driver.evaluate(openDoc, { path: "/bench/replace.md", markdown });
  const samples = [await sample(driver, "open")];
  for (let i = 1; i <= cycles; i++) {
    await driver.evaluate(replaceAll, {
      query: "的",
      replacement: "之",
      after: ["undo", "redo"],
    });
    await driver.evaluate(replaceAll, { query: "之", replacement: "的" });
    samples.push(await sample(driver, `cycle ${i}`));
  }
  return { chars: markdown.length, samples };
}

/** Opens `tabs` documents one after another, then closes them all. */
export async function tabChurn(
  driver: Driver,
  { chars, tabs }: { chars: number; tabs: number },
) {
  await keep(driver);
  const samples = [await sample(driver, "before")];
  let total = 0;
  for (let i = 0; i < tabs; i++) {
    const markdown = doc(`Tab ${i}`, chars);
    total += markdown.length;
    await driver.evaluate(openDoc, { path: `/bench/tab-${i}.md`, markdown });
  }
  samples.push(await sample(driver, `${tabs} open`));
  for (let i = 0; i < tabs; i++) await driver.evaluate(closeTab, undefined);
  samples.push(await sample(driver, "all closed"));
  return { charsPerTab: Math.round(total / tabs), samples };
}

/** A writer's session, `rounds` times: a document opened, typed into in
 *  the middle, a Replace All and its undo, zoomed in and out, read to the
 *  end, saved and closed. */
export async function mixedSession(
  driver: Driver,
  { chars, rounds }: { chars: number; rounds: number },
) {
  await keep(driver);
  const samples = [await sample(driver, "start")];
  for (let i = 0; i < rounds; i++) {
    const markdown = doc(`Session ${i}`, chars);
    await driver.evaluate(openDoc, {
      path: `/bench/session-${i}.md`,
      markdown,
    });
    await driver.evaluate(typeInMiddle, "A sentence typed in the middle. ");
    await driver.evaluate(replaceAll, {
      query: "的",
      replacement: "之",
      after: ["undo"],
    });
    for (const step of ["in", "in", "in", "out", "out", "out"])
      await driver.evaluate(async (name) => {
        window.__devEmitTauriEvent(name);
        for (let f = 0; f < 6; f++)
          await new Promise((r) => requestAnimationFrame(r));
      }, `menu-zoom-${step}`);
    await driver.evaluate(scrollThrough, 120);
    await driver.evaluate(menu, "menu-save-file");
    // Tempo: a writer pausing after a save.
    await driver.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), 500);
    await driver.evaluate(closeTab, undefined);
    samples.push(await sample(driver, `round ${i + 1}`));
  }
  return { charsPerDoc: chars, samples };
}
