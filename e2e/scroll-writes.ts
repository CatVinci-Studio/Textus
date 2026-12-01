// The per-frame scroll write counter (src/dev/scroll-writes.ts), read from
// a test: pass these to `page.evaluate` (Playwright) or `host.evaluate`
// (the WebKit runner). A dev or bench build has the counter; a production
// build doesn't. The shapes are the counter's (e2e code imports nothing
// from src/).

export interface ScrollWriteReport {
  /** Each scroller's writes in each frame, and who made them. */
  frames: {
    frame: number;
    scroller: string;
    count: number;
    writers: string[];
  }[];
  /** The most writes any one scroller took in one frame. */
  maxPerFrame: number;
  byWriter: Record<string, number>;
}

type Counter = { start(): void; stop(): ScrollWriteReport };

/** Starts counting from the next frame on. */
export function startScrollWrites() {
  (window as unknown as { __scrollWrites: Counter }).__scrollWrites.start();
}

/** Stops counting: every scroller's writes in each frame, and who wrote. */
export function stopScrollWrites(): ScrollWriteReport {
  return (
    window as unknown as { __scrollWrites: Counter }
  ).__scrollWrites.stop();
}
