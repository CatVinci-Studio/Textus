import { defineConfig, devices } from "@playwright/test";

/**
 * The e2e flows: the frontend in Chromium against the Vite dev server, with
 * the dev Tauri shim standing in for the backend. PLAYWRIGHT_PORT lets a
 * second worktree run too.
 */
const port = Number(process.env.PLAYWRIGHT_PORT) || 1430;

// Screenshot generators run on their own; measurements (benchmarks and
// stopwatch flows) are in bench/, with playwright.bench.config.ts.
const ignored = ["shots/**"];

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ignored,
  timeout: 30_000,
  // Tests share nothing, so tests rather than files spread over workers and
  // shards, which keeps the shards even.
  fullyParallel: true,
  // Four locally: the whole run in minutes; CI's runners take two.
  workers: process.env.CI ? 2 : 4,
  // No retries, on CI either: a test that fails once is a bug, in the test
  // or in the app.
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1180, height: 780 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    colorScheme: "light",
    // A failure on CI leaves its trace.
    trace: process.env.CI ? "retain-on-failure" : "off",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: ignored,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1180, height: 780 },
      },
    },
    // The same flows in Playwright's WebKit, with E2E_WEBKIT=1 (CI's
    // e2e webkit shards set it on every pull request). The width sweep and
    // the accessibility scan there only in the full suite (E2E_FULL=1):
    // Chromium runs them on every pull request.
    ...(process.env.E2E_WEBKIT
      ? [
          {
            name: "webkit",
            testIgnore: process.env.E2E_FULL
              ? ignored
              : [...ignored, "fit-sweep.spec.ts", "a11y.spec.ts"],
            use: {
              ...devices["Desktop Safari"],
              viewport: { width: 1180, height: 780 },
            },
          },
        ]
      : []),
  ],
  webServer: [
    {
      command: `npx vite --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
