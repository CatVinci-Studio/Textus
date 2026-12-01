import { execFileSync } from "node:child_process";
import { devices, expect, type Page } from "@playwright/test";
import { preview, type PreviewServer } from "vite";

// What the find benchmark needs apart from its steps: the production build
// served (`node scripts/bench-engine-build.mjs`), the engine and its
// constraints from the environment, a probe for input-to-frame latency and
// frame gaps, and the renderer's resident memory.

export const ENGINE = (process.env.BENCH_ENGINE ?? "webkit") as
  "chromium" | "webkit";
/** Chromium's CPU throttle; above 1 the page's heap is also held to 1 GB:
 *  about a one-core, 1 GB machine. */
const CPU = Number(process.env.BENCH_CPU ?? 1);
export const LABEL = [ENGINE, `cpu${CPU}`, process.env.BENCH_LABEL ?? ""]
  .filter(Boolean)
  .join("-");
const DIST = process.env.BENCH_DIST ?? "node_modules/.cache/engine-bench-dist";

export const benchUse = (port: number) => ({
  ...(ENGINE === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"]),
  browserName: ENGINE,
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  baseURL: `http://localhost:${port}`,
  launchOptions:
    ENGINE === "chromium" && CPU > 1
      ? { args: ["--js-flags=--max-old-space-size=1024"] }
      : {},
});

export async function serve(port: number): Promise<PreviewServer> {
  return preview({
    configFile: false,
    logLevel: "warn",
    build: { outDir: DIST },
    preview: { port, strictPort: true },
  });
}

export async function throttle(page: Page) {
  if (ENGINE !== "chromium" || CPU <= 1) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
}

/** Installed before load: each key, click and wheel's time to the frame
 *  after it, and every frame's interval while `frames.on`. */
export function installFrameProbe() {
  const w = window as unknown as Record<string, unknown>;
  const latencies: number[] = [];
  const frames: number[] = [];
  const state = { on: false, last: 0, pending: Promise.resolve() };
  const measure = (event: Event) => {
    const stamp = event.timeStamp;
    state.pending = new Promise((resolve) =>
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          latencies.push(performance.now() - stamp);
          resolve();
        };
        channel.port2.postMessage(null);
      }),
    );
  };
  // Text an input method or Playwright inserts comes with no key.
  for (const type of ["keydown", "click", "beforeinput"])
    window.addEventListener(type, measure, true);
  const tick = (now: number) => {
    if (!state.on) return;
    if (state.last) frames.push(now - state.last);
    state.last = now;
    requestAnimationFrame(tick);
  };
  w.__probe = {
    latencies,
    frames,
    settled: () => state.pending,
    start() {
      latencies.length = 0;
      frames.length = 0;
      state.on = true;
      state.last = 0;
      requestAnimationFrame(tick);
    },
    stop() {
      state.on = false;
      return { latencies: [...latencies], frames: [...frames] };
    },
  };
}

export type Probe = {
  settled: () => Promise<void>;
  start: () => void;
  stop: () => { latencies: number[]; frames: number[] };
};

export const probeStart = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __probe: Probe }).__probe.start(),
  );
export const probeStop = (page: Page) =>
  page.evaluate(async () => {
    const p = (window as unknown as { __probe: Probe }).__probe;
    await p.settled();
    return p.stop();
  });

export function pct(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
export const r1 = (n: number) => Math.round(n * 10) / 10;

/** Frame intervals summed up: the median, the longest, and how many went
 *  past two and six frames at 60 Hz. */
export const frameStats = (frames: number[]) => ({
  frames: frames.length,
  p50: r1(pct(frames, 0.5)),
  p95: r1(pct(frames, 0.95)),
  max: r1(Math.max(0, ...frames)),
  over33: frames.filter((f) => f > 33.4).length,
  over100: frames.filter((f) => f > 100).length,
});

/** Seconds since a process started, from ps's [[dd-]hh:]mm:ss. */
function elapsed(etime: string): number {
  const [days, rest] = etime.includes("-") ? etime.split("-") : ["0", etime];
  return (
    Number(days) * 86400 +
    rest
      .split(":")
      .map(Number)
      .reduce((sum, n) => sum * 60 + n, 0)
  );
}

/** Resident memory of the processes that render this run's pages (MB):
 *  Chromium's renderers below this process; WebKit's WebContent processes,
 *  which launchd starts, those started within a minute after this run's
 *  browser, or within `window` seconds (another WebKit started meanwhile
 *  would be counted too). `age` in seconds. */
export function renderers(
  window = 60,
): { pid: number; rss: number; age: number }[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,etime=,command="], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({
      pid: +m[1],
      ppid: +m[2],
      rss: +m[3],
      age: elapsed(m[4]),
      cmd: m[5],
    }));
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rows)
      if (!mine.has(r.pid) && mine.has(r.ppid)) {
        mine.add(r.pid);
        grew = true;
      }
  }
  if (ENGINE === "chromium")
    return rows.filter(
      (r) => mine.has(r.pid) && r.cmd.includes("--type=renderer"),
    );
  const browser = rows.find(
    (r) => mine.has(r.pid) && r.cmd.includes("Playwright.app/Contents/MacOS"),
  );
  return rows.filter(
    (r) =>
      browser &&
      r.cmd.includes("WebKit.WebContent") &&
      r.age <= browser.age &&
      r.age >= browser.age - window,
  );
}

export const rendererMB = () =>
  Math.round(renderers().reduce((kb, r) => kb + r.rss, 0) / 1024);

/** Samples `rendererMB` every 100 ms while `act` runs: the most it held. */
export async function peakMB<T>(act: () => Promise<T>) {
  let peak = rendererMB();
  const timer = setInterval(() => {
    peak = Math.max(peak, rendererMB());
    peakMB.last = peak;
  }, 100);
  // The climb, for a renderer that may not live to report its peak.
  const told = setInterval(() => console.log(`[memory] ${peak} MB`), 5000);
  try {
    const result = await act();
    return { result, peak: Math.max(peak, rendererMB()) };
  } finally {
    clearInterval(timer);
    clearInterval(told);
  }
}
/** The most the last `peakMB` saw, kept when `act` failed. */
peakMB.last = 0;

/** Opens `markdown` at `path` by a drop and waits for it to settle. */
export async function openDocument(page: Page, path: string, markdown: string) {
  await page.evaluate(
    ({ path, markdown }) => {
      const w = window as unknown as Record<string, unknown> & {
        __devEmitTauriEvent: (name: string, payload: unknown) => void;
      };
      w.__devFiles = { ...(w.__devFiles as object), [path]: markdown };
      w.__devEmitTauriEvent("tauri://drag-drop", {
        paths: [path],
        position: { x: 0, y: 0 },
      });
    },
    { path, markdown },
  );
  const first = markdown.split("\n")[0].replace(/^#+ /, "");
  await expect(
    page.locator('[data-active-tab="true"] .ProseMirror').first(),
  ).toContainText(first, { timeout: 120_000 });
  await page.waitForTimeout(ENGINE === "webkit" ? 6000 : 4000);
}

export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFklEQVR42mP8z8DwnwEJMDGgAeIEAKrBAgEB5w3qAAAAAElFTkSuQmCC",
  "base64",
);
