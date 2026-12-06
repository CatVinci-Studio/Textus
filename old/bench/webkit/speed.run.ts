import { test } from "@playwright/test";
import { openApp } from "./app";
import type { WebKitHost } from "./host";
import { record } from "./report";
import {
  folderSearch,
  openLarge,
  scrollDocument,
  scrollTree,
  type SpeedDriver,
} from "../perf/speed-scenarios";

// The speed benchmarks (bench/perf/speed-scenarios.ts) in the macOS app's own
// WebKit, driven by native trackpad scroll events and key presses.
// Measures; asserts nothing. Env as speed.perf.ts: SPEED_SCENARIOS
// (scroll,tree,open,search), SPEED_CHARS, SPEED_OPEN_CHARS, SPEED_FILES,
// SPEED_EVENTS, BENCH_LABEL.

const env = (name: string, fallback: number) =>
  Number(process.env[name] ?? fallback);
const PICKED = (process.env.SPEED_SCENARIOS ?? "scroll,tree,open,search").split(
  ",",
);

function driverOf(host: WebKitHost): SpeedDriver {
  // A trackpad scroll: the first event begins it, as a finger put down.
  let began = false;
  return {
    evaluate: (fn, arg) => host.evaluate(fn, arg, 10 * 60_000),
    async wheel(x, y, dy) {
      await host.wheel({ x, y, dy, phase: began ? "changed" : "began" });
      began = true;
    },
    async key(text) {
      await host.key(text);
    },
  };
}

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
  test(`speed in WKWebView: ${name}`, async () => {
    test.skip(!PICKED.includes(name), "not in SPEED_SCENARIOS");
    const host = await openApp({ settings: { newDocumentMode: "tab" } });
    try {
      const result = await run(driverOf(host));
      record(`speed ${name}`, {
        engine: "wkwebview",
        label: process.env.BENCH_LABEL ?? "",
        ...result,
      });
    } finally {
      await host.close();
    }
  });
