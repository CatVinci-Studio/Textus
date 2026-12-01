import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type Page } from "@playwright/test";
import { openApp } from "../helpers";
import { pct } from "./probes";

// Pictures: a document of many large ones opened and scrolled through, and
// large picture files dropped in from a file manager. The pictures are
// PERF_JPEG and PERF_PNG (paths to real files; e.g. 6000x4000 JPEG, a
// 20 MB PNG). A drop answers the backend's calls as Tauri's IPC would hand
// them over: arguments through JSON.stringify, answers through
// Response.json(). Asserts nothing. Env: PERF_RUNS (default 5),
// PERF_CPU_THROTTLE, PERF_LABEL, PERF_BASE_URL.

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const RUNS = Number(process.env.PERF_RUNS) || 5;
if (process.env.PERF_BASE_URL) test.use({ baseURL: process.env.PERF_BASE_URL });
const JPEG = process.env.PERF_JPEG;
const PNG = process.env.PERF_PNG;
const COUNT = 24;

let served = "";
test.beforeAll(async () => {
  if (!JPEG || !PNG) return;
  const files: Record<string, [string, Buffer]> = {
    "/jpg": ["image/jpeg", readFileSync(JPEG)],
    "/png": ["image/png", readFileSync(PNG)],
  };
  const server = createServer((req, res) => {
    const [type, body] = files[(req.url ?? "").split("?")[0]] ?? [];
    res.writeHead(body ? 200 : 404, {
      "content-type": type ?? "text/plain",
      "access-control-allow-origin": "*",
    });
    res.end(body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  served = `http://127.0.0.1:${port}`;
  process.once("exit", () => server.close());
});

async function fresh(page: Page, browserName: string, fs?: string[]) {
  // The dropped files, so a drop takes them for files rather than folders.
  if (fs)
    await page.addInitScript((paths) => {
      (window as unknown as Record<string, unknown>).__devFs =
        Object.fromEntries(paths.map((p) => [p, ""]));
    }, fs);
  const slow = Number(process.env.PERF_CPU_THROTTLE);
  if (slow > 1 && browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
  }
  await openApp(page, { settings: { language: "en", newDocumentMode: "tab" } });
  // Pictures from a plain HTTP server: megabytes fulfilled by page.route
  // stall WebKit's page for a tenth of a second or more each, which is
  // Playwright's cost, not the page's.
  await page.evaluate((served) => {
    const w = window as unknown as {
      __TAURI_INTERNALS__: { convertFileSrc: (path: string) => string };
    };
    w.__TAURI_INTERNALS__.convertFileSrc = (path) =>
      `${served}/${path.endsWith(".png") ? "png" : "jpg"}?${encodeURIComponent(path)}`;
  }, served);
}

function save(name: string, result: object) {
  console.log(JSON.stringify(result));
  const out = join(root, "test-results", "perf", process.env.PERF_LABEL ?? "");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${name}.json`), JSON.stringify(result, null, 2));
}

/** Frames while scrolling from top to end, a third of a screen a frame. */
async function scrollThrough(page: Page) {
  return page.evaluate(async () => {
    const scroller = document.querySelector<HTMLElement>(
      '[data-active-tab="true"] > .editor-scroll',
    )!;
    scroller.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 500));
    const frames: number[] = [];
    let last = performance.now();
    const step = scroller.clientHeight / 3;
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        frames.push(now - last);
        last = now;
        const before = scroller.scrollTop;
        scroller.scrollTop += step;
        if (scroller.scrollTop === before || frames.length > 2000) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return frames.slice(1);
  });
}

test("images: a document of many large pictures", async ({
  browser,
  browserName,
}) => {
  test.skip(!JPEG || !PNG, "PERF_JPEG and PERF_PNG name the pictures");
  test.setTimeout(30 * 60_000);
  const markdown = Array.from(
    { length: COUNT },
    (_, i) =>
      `## Picture ${i}\n\n${"Some words about it. ".repeat(30)}\n\n![](pics/p${i}.${i % 2 ? "png" : "jpg"})\n`,
  ).join("\n");
  const runs: Record<string, number>[] = [];
  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await fresh(page, browserName);
    const visible = await page.evaluate(
      async ({ markdown, count }) => {
        const w = window as unknown as Record<string, unknown> & {
          __devEmitTauriEvent: (name: string, payload: unknown) => void;
        };
        w.__devFiles = { "/bench/pictures.md": markdown };
        // As the backend reads them from the files' headers.
        w.__devPictureSizes = Object.fromEntries(
          Array.from({ length: count }, (_, i) => [
            `/bench/pics/p${i}.${i % 2 ? "png" : "jpg"}`,
            i % 2
              ? { width: 2600, height: 2600 }
              : { width: 6000, height: 4000 },
          ]),
        );
        const start = performance.now();
        w.__devEmitTauriEvent("tauri://drag-drop", {
          paths: ["/bench/pictures.md"],
          position: { x: 0, y: 0 },
        });
        // The first picture drawn.
        for (;;) {
          const img = document.querySelector<HTMLImageElement>(
            '[data-active-tab="true"] .ProseMirror .image-view img',
          );
          if (img?.complete && img.naturalWidth > 0) break;
          if (performance.now() - start > 20_000) break;
          await new Promise((r) => requestAnimationFrame(r));
        }
        return performance.now() - start;
      },
      { markdown, count: COUNT },
    );
    await page.waitForTimeout(1000);
    const frames = await scrollThrough(page);
    runs.push({
      visible,
      longestFrame: Math.max(...frames),
      over50: frames.filter((f) => f > 50).length,
      p95: pct(frames, 0.95),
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
  save(`images-doc-${browserName}`, {
    pictures: COUNT,
    engine: browserName,
    throttle: Number(process.env.PERF_CPU_THROTTLE) || 1,
    runs: RUNS,
    firstPictureMs: med("visible"),
    scrollLongestFrameMs: med("longestFrame"),
    scrollFramesOver50: med("over50"),
    scrollFrameP95Ms: med("p95"),
  });
});

test("images: large picture files dropped from a file manager", async ({
  browser,
  browserName,
}) => {
  test.skip(!JPEG || !PNG, "PERF_JPEG and PERF_PNG name the pictures");
  test.setTimeout(30 * 60_000);
  const files = { "/drop/a.jpg": JPEG!, "/drop/b.png": PNG! };
  const base64 = Object.fromEntries(
    Object.entries(files).map(([to, from]) => [
      to,
      readFileSync(from).toString("base64"),
    ]),
  );
  const runs: Record<string, number>[] = [];
  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await fresh(page, browserName, Object.keys(files));
    await page.evaluate((base64) => {
      const w = window as unknown as Record<string, unknown> & {
        __TAURI_INTERNALS__: {
          invoke: (cmd: string, args?: unknown) => Promise<unknown>;
        };
      };
      const sent: Record<string, number> = { bytes: 0, calls: 0 };
      w.__sent = sent;
      const original = w.__TAURI_INTERNALS__.invoke;
      let n = 0;
      w.__TAURI_INTERNALS__.invoke = async (cmd, args = {}) => {
        const a = args as Record<string, string>;
        if (cmd === "read_binary_file_base64") {
          const body = JSON.stringify(base64[a.path]);
          sent.bytes += body.length;
          sent.calls++;
          return new Response(body).json();
        }
        if (cmd === "save_pasted_image" || cmd === "save_image_file") {
          const body = JSON.stringify(args);
          sent.bytes += body.length;
          sent.calls++;
          const ext = a.ext ?? "jpg";
          const name = `image-${++n}.${ext}`;
          return new Response(
            JSON.stringify({
              src: `assets/${name}`,
              embed: null,
              path: `/bench/assets/${name}`,
            }),
          ).json();
        }
        return original(cmd, args);
      };
    }, base64);
    const r = await page.evaluate(async (paths) => {
      const w = window as unknown as Record<string, unknown> & {
        __devEmitTauriEvent: (name: string, payload: unknown) => void;
      };
      let last = performance.now();
      let gap = 0;
      let on = true;
      const tick = () => {
        const now = performance.now();
        gap = Math.max(gap, now - last);
        last = now;
        if (on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const box = document
        .querySelector('[data-active-tab="true"] .ProseMirror')!
        .getBoundingClientRect();
      const position = { x: box.x + box.width / 2, y: box.y + 20 };
      w.__devEmitTauriEvent("tauri://drag-enter", { paths, position });
      w.__devEmitTauriEvent("tauri://drag-over", { position });
      await new Promise((r) => setTimeout(r, 300));
      const start = performance.now();
      w.__devEmitTauriEvent("tauri://drag-drop", { paths, position });
      const count = () =>
        document.querySelectorAll(
          '[data-active-tab="true"] .ProseMirror .image-view img',
        ).length;
      while (count() < paths.length && performance.now() - start < 20_000)
        await new Promise((r) => requestAnimationFrame(r));
      const ms = performance.now() - start;
      on = false;
      const sent = w.__sent as Record<string, number>;
      return { ms, gap, mb: sent.bytes / 1048576, calls: sent.calls };
    }, Object.keys(files));
    runs.push(r);
    await context.close();
  }
  const med = (k: string) =>
    Math.round(
      pct(
        runs.map((r) => r[k]),
        0.5,
      ),
    );
  save(`images-drop-${browserName}`, {
    files: Object.keys(files).length,
    engine: browserName,
    throttle: Number(process.env.PERF_CPU_THROTTLE) || 1,
    runs: RUNS,
    insertedMs: med("ms"),
    longestFrameMs: med("gap"),
    ipcMB: med("mb"),
    ipcCalls: med("calls"),
  });
});
