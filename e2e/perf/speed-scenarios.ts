import { frameStats, pct, r1 } from "./bench-page";
import { mixedMillion } from "./mixed-doc";
import { openDoc } from "./session-actions";

// The speed benchmarks' scenarios, written once for any driver: Playwright's
// WebKit and Chromium (speed.perf.ts) and the macOS app's WebKit
// (e2e/webkit/speed.run.ts). Input comes as real input - wheel events and
// key presses from the driver - and the page times it: every frame's
// interval while the input runs, each key from its event to the frame
// after it.

export interface SpeedDriver {
  evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<Awaited<R>>;
  /** One wheel event at a point in the page, `dy` px down. */
  wheel(x: number, y: number, dy: number): Promise<void>;
  /** One key pressed and let go, into whatever has the focus. */
  key(text: string): Promise<void>;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Page function: starts timing frames and keys. */
function timingStart() {
  const w = window as unknown as {
    __timing?: { on: boolean; frames: number[]; keys: number[] };
  };
  const timing = { on: true, frames: [] as number[], keys: [] as number[] };
  w.__timing = timing;
  let last = 0;
  const tick = (now: number) => {
    if (!timing.on) return;
    if (last) timing.frames.push(now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const key = (event: Event) => {
    if (!timing.on) return;
    const stamp = event.timeStamp;
    requestAnimationFrame(() =>
      setTimeout(() => timing.keys.push(performance.now() - stamp), 0),
    );
  };
  window.addEventListener("keydown", key, { capture: true });
}

/** Page function: stops timing, after the last key's frame. */
async function timingStop() {
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
  const w = window as unknown as {
    __timing: { on: boolean; frames: number[]; keys: number[] };
  };
  w.__timing.on = false;
  return { frames: w.__timing.frames, keys: w.__timing.keys };
}

const keyStats = (keys: number[]) => ({
  keys: keys.length,
  p50: r1(pct(keys, 0.5)),
  p95: r1(pct(keys, 0.95)),
  max: r1(Math.max(0, ...keys)),
});

/** The middle of the first element `selector` finds, and whether it is
 *  there. */
function middleOf(selector: string) {
  const el = document.querySelector(selector);
  if (!el) return null;
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** Wheels `events` steps of `step` px down at a point, a step a frame. */
async function wheelDown(
  driver: SpeedDriver,
  at: { x: number; y: number },
  events: number,
  step: number,
) {
  for (let i = 0; i < events; i++) {
    await driver.wheel(at.x, at.y, step);
    await pause(16);
  }
}

const keep = (driver: SpeedDriver) =>
  driver.evaluate(openDoc, {
    path: "/bench/kept.md",
    markdown: "# Kept\n\nThe document the window keeps.",
  });

/** Wheels down through a long document: the frames while it scrolls. */
export async function scrollDocument(
  driver: SpeedDriver,
  { chars, events }: { chars: number; events: number },
) {
  const markdown = `# Scrolling\n\n${mixedMillion(chars).markdown}`;
  await keep(driver);
  await driver.evaluate(openDoc, { path: "/bench/scroll.md", markdown });
  await driver.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), 2000);
  const scroller = '[data-active-tab="true"] .editor-scroll';
  const at = await driver.evaluate(middleOf, scroller);
  if (!at) throw new Error("no document scroller");
  const top = () =>
    driver.evaluate((s) => document.querySelector(s)!.scrollTop, scroller);
  const from = await top();
  await driver.evaluate(timingStart, undefined);
  await wheelDown(driver, at, events, 40);
  const { frames } = await driver.evaluate(timingStop, undefined);
  return {
    chars: markdown.length,
    scrolledPx: Math.round((await top()) - from),
    ...frameStats(frames),
  };
}

/** A folder of `files` notes at the folder's top, `chars` characters each. */
function folderOf(files: number, chars: number) {
  const text = mixedMillion(Math.max(chars, 1000)).markdown.slice(0, chars);
  const fs: Record<string, string> = {};
  for (let i = 0; i < files; i++)
    fs[`/bench-folder/note-${String(i).padStart(5, "0")}.md`] =
      `# Note ${i}\n\nfieldwork ${i % 97}\n\n${text}`;
  return fs;
}

/** Opens `fs` as the window's folder; resolves once the tree lists it. */
async function openFolder(driver: SpeedDriver, fs: Record<string, string>) {
  await driver.evaluate(async (fs) => {
    const w = window as unknown as Record<string, unknown> & {
      __devEmitTauriEvent: (name: string) => void;
    };
    w.__devFs = fs;
    w.__devPickFolder = "/bench-folder";
    w.__devEmitTauriEvent("menu-open-folder");
    const end = performance.now() + 60_000;
    // Listed, and the sidebar done sliding in: its first row is what a
    // pointer at its middle lands on.
    const shown = () => {
      const row = document.querySelector(".file-tree [data-path]");
      if (
        !row ||
        document.querySelectorAll(".file-tree [data-path]").length < 20
      )
        return false;
      const box = row.getBoundingClientRect();
      const at = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return !!at && row.contains(at);
    };
    while (!shown()) {
      if (performance.now() > end) throw new Error("the tree never showed");
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, fs);
}

/** Wheels down the file tree of a large folder: the frames meanwhile. */
export async function scrollTree(
  driver: SpeedDriver,
  { files, events }: { files: number; events: number },
) {
  await keep(driver);
  await openFolder(driver, folderOf(files, 200));
  const at = await driver.evaluate(middleOf, ".file-tree [data-path]");
  if (!at) throw new Error("no tree rows");
  // The tree's scroller: the rows' nearest ancestor that scrolls.
  const top = () =>
    driver.evaluate(() => {
      let el = document.querySelector(".file-tree [data-path]");
      while (
        el &&
        !(
          el.scrollHeight > el.clientHeight + 1 &&
          /auto|scroll/.test(getComputedStyle(el).overflowY)
        )
      )
        el = el.parentElement;
      return el?.scrollTop ?? 0;
    }, undefined);
  const from = await top();
  await driver.evaluate(timingStart, undefined);
  await wheelDown(driver, at, events, 40);
  const { frames } = await driver.evaluate(timingStop, undefined);
  return {
    files,
    scrolledPx: Math.round((await top()) - from),
    ...frameStats(frames),
  };
}

/** Opens a large file: until its first line shows, and until no frame
 *  has taken over 50 ms for a second. */
export async function openLarge(
  driver: SpeedDriver,
  { chars }: { chars: number },
) {
  const markdown = `# Opening\n\n${mixedMillion(chars).markdown}`;
  await keep(driver);
  const times = await driver.evaluate(
    async ({ markdown }) => {
      const w = window as unknown as Record<string, unknown> & {
        __devEmitTauriEvent: (name: string, payload: unknown) => void;
      };
      w.__devFiles = {
        ...(w.__devFiles as object),
        "/bench/large.md": markdown,
      };
      const start = performance.now();
      w.__devEmitTauriEvent("tauri://drag-drop", {
        paths: ["/bench/large.md"],
        position: { x: 0, y: 0 },
      });
      const frames: number[] = [];
      let shown = 0;
      let last = performance.now();
      let calm = 0;
      for (;;) {
        const now: number = await new Promise((r) => requestAnimationFrame(r));
        frames.push(now - last);
        last = now;
        if (!shown) {
          const text = document.querySelector(
            '[data-active-tab="true"] .ProseMirror',
          )?.textContent;
          if (text?.startsWith("Opening")) shown = now - start;
        } else if (frames[frames.length - 1] > 50) calm = now;
        else if (now - (calm || start + shown) > 1000)
          return {
            shownMs: shown,
            settledMs: (calm || start + shown) - start,
            longestFrame: Math.max(...frames),
          };
        if (now - start > 300_000) throw new Error("never settled");
      }
    },
    { markdown },
  );
  return {
    chars: markdown.length,
    shownMs: r1(times.shownMs),
    settledMs: r1(times.settledMs),
    longestFrameMs: r1(times.longestFrame),
  };
}

/** Types a query into the folder search, a key every 150 ms: each key's
 *  time to its frame, the frames meanwhile, and the hits' arrival after
 *  the last key. */
export async function folderSearch(
  driver: SpeedDriver,
  { files, chars, query }: { files: number; chars: number; query: string },
) {
  await keep(driver);
  await openFolder(driver, folderOf(files, chars));
  await driver.evaluate(async () => {
    document.querySelector<HTMLElement>('[data-rail-id="search"]')!.click();
    const end = performance.now() + 30_000;
    while (!document.querySelector(".search-panel input")) {
      if (performance.now() > end) throw new Error("no search box");
      await new Promise((r) => requestAnimationFrame(r));
    }
    document.querySelector<HTMLInputElement>(".search-panel input")!.focus();
  }, undefined);
  await driver.evaluate(timingStart, undefined);
  for (const ch of query) {
    await driver.key(ch);
    await pause(150);
  }
  const hitsMs = await driver.evaluate(async (query) => {
    const start = performance.now();
    const input = document.querySelector<HTMLInputElement>(
      ".search-panel input",
    )!;
    if (input.value !== query)
      throw new Error(`the box reads "${input.value}"`);
    while (!document.querySelector(".search-text-line")) {
      if (performance.now() - start > 60_000) throw new Error("no hits");
      await new Promise((r) => requestAnimationFrame(r));
    }
    return performance.now() - start;
  }, query);
  const { frames, keys } = await driver.evaluate(timingStop, undefined);
  return {
    files,
    chars: files * chars,
    query,
    hitsAfterLastKeyMs: r1(hitsMs),
    ...keyStats(keys),
    longestFrame: frameStats(frames).max,
  };
}
