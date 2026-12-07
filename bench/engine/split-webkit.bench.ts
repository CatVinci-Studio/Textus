import { devices, test } from "@playwright/test";
import { defineEngineBench } from "./engine-run";
import { SPLIT_GESTURES, openSplitApp } from "./split-gestures";

// A window with a split, in WebKit (a Mac's WKWebView): frames and the
// probe only. `npm run bench:split`.
test.use({
  ...devices["Desktop Safari"],
  browserName: "webkit",
  viewport: { width: 1440, height: 900 },
});
defineEngineBench("webkit", SPLIT_GESTURES, openSplitApp);
