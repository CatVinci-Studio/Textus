import { defineConfig, devices } from "@playwright/test";

/**
 * Measurements, not tests: CI runs none of them. One project per kind
 * (bench/<kind>/); pick one with --project, or with the npm scripts
 * (bench:*, test:perf). docs/dev/testing.md has each one's knobs.
 *
 * - motion: frame timing of every animated surface, animations on.
 * - engine: the window engine's gestures frame by frame, from the bench
 *   build (`node scripts/bench-engine-build.mjs`), which they serve
 *   themselves.
 * - perf: large documents, typing, find, plugins, memory, speed; one at
 *   a time, each run takes minutes.
 * - frames: the stopwatch flows, checks of timing or of motion frame by
 *   frame: a loaded machine fails them.
 * - webkit-host: the real-WebKit runner (*.run.ts): the built frontend in
 *   a WKWebView, the macOS app's own engine, driven by native trackpad
 *   events. macOS only.
 */
const port = Number(process.env.PLAYWRIGHT_PORT) || 1450;

const chrome = (width: number, height: number) => ({
  ...devices["Desktop Chrome"],
  viewport: { width, height },
});

export default defineConfig({
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1180, height: 780 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    colorScheme: "light",
  },
  projects: [
    {
      name: "motion",
      testDir: "./bench/motion",
      testMatch: "*.bench.ts",
      timeout: 120_000,
      use: chrome(1440, 900),
    },
    {
      name: "engine",
      testDir: "./bench/engine",
      testMatch: "*.bench.ts",
      timeout: 120_000,
      use: chrome(1440, 900),
    },
    {
      name: "perf",
      testDir: "./bench/perf",
      testMatch: "*.perf.ts",
      outputDir: "test-results/perf-run",
      fullyParallel: false,
      workers: 1,
      use: {
        ...chrome(1180, 780),
        // The headless shell ran no animation frames on macOS 27.
        ...(process.env.TYPING_ENGINE === "webkit"
          ? {}
          : { channel: "chromium" }),
      },
    },
    {
      name: "frames",
      testDir: "./bench/frames",
      testMatch: "*.spec.ts",
      use: chrome(1180, 780),
    },
    {
      name: "webkit-host",
      testDir: "./bench/webkit",
      testMatch: "*.run.ts",
      outputDir: "test-results/webkit-run",
      fullyParallel: false,
      workers: 1,
      timeout: 10 * 60_000,
    },
  ],
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
