import { devices, test } from "@playwright/test";
import { defineEngineBench } from "./engine-run";
import { SPLIT_GESTURES, openSplitApp } from "./split-gestures";

// A window with a split, in Chromium: traced, and again with the CPU
// throttled; the page's heap held to 1 GB. `npm run bench:split`.
test.use({
  ...devices["Desktop Chrome"],
  browserName: "chromium",
  viewport: { width: 1440, height: 900 },
  launchOptions: { args: ["--js-flags=--max-old-space-size=1024"] },
});
defineEngineBench("chromium", SPLIT_GESTURES, openSplitApp);
