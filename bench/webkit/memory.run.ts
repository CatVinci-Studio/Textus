import { test } from "@playwright/test";
import { openApp } from "./app";
import type { WebKitHost } from "./host";
import { record } from "./report";
import { watchEditors } from "../perf/memory-probe";
import {
  mixedSession,
  replaceAllCycles,
  tabChurn,
  type Driver,
} from "../perf/memory-scenarios";

// The memory benchmarks (bench/perf/memory-scenarios.ts) in the macOS app's
// own WebKit, with the web content process's footprint as Activity
// Monitor counts it. Measures; asserts nothing. Env as memory.perf.ts:
// MEM_SCENARIOS (replace,tabs,session), MEM_CHARS, MEM_CYCLES, MEM_TABS,
// MEM_TAB_CHARS, MEM_ROUNDS, BENCH_LABEL.

const env = (name: string, fallback: number) =>
  Number(process.env[name] ?? fallback);
const PICKED = (process.env.MEM_SCENARIOS ?? "replace,tabs,session").split(",");
const MB = 1024 * 1024;

const driverOf = (host: WebKitHost): Driver => ({
  evaluate: (fn, arg) => host.evaluate(fn, arg, 30 * 60_000),
  async process() {
    const { webContent } = await host.memory();
    return {
      residentMB: Math.round(webContent.resident / MB),
      footprintMB: Math.round(webContent.footprint / MB),
      threads: webContent.threads,
    };
  },
  collectGarbage: async () => {},
});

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
  test(`memory in WKWebView: ${name}`, async () => {
    test.skip(!PICKED.includes(name), "not in MEM_SCENARIOS");
    const host = await openApp({
      scripts: [`(${watchEditors.toString()})()`],
      settings: { newDocumentMode: "tab" },
    });
    try {
      const result = await run(driverOf(host));
      record(`memory ${name}`, {
        engine: "wkwebview",
        label: process.env.BENCH_LABEL ?? "",
        ...result,
      });
    } finally {
      await host.close();
    }
  });
