import type { FrameJob } from "./frame-loop";
import { SCROLL_REST_MS } from "../../platform/utils/timing";

/**
 * A page's one signal of rest (ScrollOwner.atRest): it moved (a scroll, a
 * stretch springing back) and has not for SCROLL_REST_MS. What lets go of
 * what is drawn far away waits for it, so nothing is let go while the
 * reader scrolls past it.
 */
export class ScrollRest {
  private movedAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly waiting = new Set<FrameJob>();

  /** `ask`: runs a job in the page's next frame. */
  constructor(private readonly ask: (job: FrameJob) => void) {}

  /** The page moved: it rests again SCROLL_REST_MS from now. */
  moved(): void {
    this.movedAt = performance.now();
    if (!this.waiting.size) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.rested, SCROLL_REST_MS);
  }

  /** Whether the page moved within the last SCROLL_REST_MS. */
  moving(): boolean {
    return performance.now() - this.movedAt < SCROLL_REST_MS;
  }

  /** `job` run in the page's frame once it rests. */
  atRest(job: FrameJob): void {
    this.waiting.add(job);
    if (this.timer === undefined)
      this.timer = setTimeout(this.rested, SCROLL_REST_MS);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.waiting.clear();
  }

  private readonly rested = () => {
    this.timer = undefined;
    const jobs = [...this.waiting];
    this.waiting.clear();
    for (const job of jobs) this.ask(job);
  };
}
