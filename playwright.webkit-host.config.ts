import { defineConfig } from "@playwright/test";

/**
 * The real-WebKit runner's scenarios (e2e/webkit/*.run.ts): the built
 * frontend in a WKWebView, the macOS app's own engine, driven by native
 * trackpad events. macOS only; one at a time; not CI. Build the frontend
 * first: `node scripts/bench-engine-build.mjs`.
 */
export default defineConfig({
  testDir: "./e2e/webkit",
  testMatch: "*.run.ts",
  outputDir: "test-results/webkit-run",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 10 * 60_000,
  reporter: [["list"]],
});
