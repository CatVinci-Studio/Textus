import { frameClock } from "../frame/clock";

/**
 * A scroller's one frame of drawing by what is on screen (the render
 * scheduler): every job asked for since the last frame reads the layout
 * and decides, all before any of them writes; their writes then run as
 * one change of the page, held by its one anchor and written once.
 *
 *   read   - each job, in the order asked: measure, decide;
 *   write  - what they decided, together (blocks drawn or let go, heavy
 *            views made or undrawn): one restyle, one layout;
 *   anchor - the owner's change reads its anchor before, puts it back
 *            after, in one write.
 *
 * Paused - its jobs kept, none run - while the owner says so (a pinch in
 * a session, the page pulled past an end) and while the window's islands
 * move (frameClock: the views are at their end size from the motion's
 * first frame, so measuring mid-motion buys nothing). `resume` asks for
 * the frame again once the pause may be over.
 */

/** Reads and decides; returns what to write, or nothing. */
export type FrameJob = () => (() => void) | null | undefined | void;

export interface FrameHost {
  /** Why nothing may be measured or drawn now, if anything. */
  paused(): boolean;
  /** Run before the frame's jobs read anything (an editor's click read
   *  into its state, so every job measures the caret it will have). */
  prologue?(): void;
  /** Runs `write` as one held change of the page. */
  held(write: () => void): void;
  /** The frame begun: runs `pass` (the jobs), or a change of its own
   *  with the pass inside it (a pinch landing). */
  frame?(pass: () => void): void;
}

export class FrameLoop {
  private readonly asked = new Set<FrameJob>();
  private frame = 0;
  private running = false;
  private ticking = false;
  /** The page changed outside the frame's pass, since its last. */
  private passed = false;
  private readonly unsettled: () => void;

  constructor(private readonly host: FrameHost) {
    this.unsettled = frameClock.onSettled(this.resume);
  }

  /** `job` run in the next frame (once, however often asked). */
  ask(job: FrameJob): void {
    this.asked.add(job);
    this.schedule();
  }

  /** A pause may be over (a session ended, a stretch sprang back). */
  readonly resume = (): void => {
    if (this.asked.size) this.schedule();
  };

  /** The next frame asked for, jobs or not (the host's own work in it). */
  wake(): void {
    this.schedule();
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.asked.clear();
    this.unsettled();
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (): void => {
    this.frame = 0;
    // The page changed and was held before the frame (a pinch landed at
    // its gesture's end): this frame has its write, and its reads would be
    // of a page laid out anew. The pass is the next frame's.
    if (this.passed) {
      this.passed = false;
      this.resume();
      return;
    }
    this.ticking = true;
    try {
      if (this.host.frame) this.host.frame(() => this.run());
      else this.run();
    } finally {
      this.ticking = false;
    }
  };

  /** The host changed the page and held it outside the frame's pass:
   *  the frame that follows passes its turn. */
  changed(): void {
    if (!this.ticking) this.passed = true;
  }

  private run(): void {
    if (this.running) return;
    if (!this.asked.size || frameClock.moving() || this.host.paused()) return;
    this.host.prologue?.();
    const jobs = [...this.asked];
    this.asked.clear();
    const writes: (() => void)[] = [];
    // What the jobs' writes ask for (blocks drawn tell the drawer) is the
    // next frame's.
    this.running = true;
    try {
      for (const job of jobs) {
        const write = job();
        if (write) writes.push(write);
      }
      if (writes.length)
        this.host.held(() => {
          for (const write of writes) write();
        });
    } finally {
      this.running = false;
    }
  }
}
