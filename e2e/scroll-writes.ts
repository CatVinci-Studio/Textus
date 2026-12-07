// The per-frame scroll write counter (src/platform/dev/scroll-writes.ts), read from
// a test: pass these to `page.evaluate` (Playwright) or `host.evaluate`
// (the WebKit runner). A dev or bench build has the counter; a production
// build doesn't. Its shapes are in src/platform/dev/dev-window.d.ts.

/** Each scroller's writes in each frame, and who made them. */
export type ScrollWriteReport = ReturnType<
  NonNullable<Window["__scrollWrites"]>["stop"]
>;

/** Starts counting from the next frame on. */
export function startScrollWrites() {
  window.__scrollWrites!.start();
}

/** Stops counting: every scroller's writes in each frame, and who wrote. */
export function stopScrollWrites(): ScrollWriteReport {
  return window.__scrollWrites!.stop();
}
