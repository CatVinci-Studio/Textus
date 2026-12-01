import { anchorOffset, blockAnchor, stillBlock, type Anchor } from "./anchor";
import { userInputs } from "./user-input";
import { Scope } from "../../utils/scope";
import { glide, stopGlide } from "./scroll-glide";
import type { DurationToken } from "../motion/motion";
import { alignedTarget, type Align, type Box } from "./scroll-align";
import { FrameLoop, type FrameJob } from "./frame-loop";
import { revealsFocus } from "./focus-spot";
import {
  forgetOwner,
  ownerOf,
  setOwner,
  watchSize,
  type Watched,
} from "./owners";
import { ScrollRest } from "./scroll-rest";
import { createSubscribers } from "../../utils/store";
import { jobOf } from "./owner-changes";

export type { Align, FrameJob, Watched };
export { ownerOf, watchSize };

/**
 * The one writer of a document scroller's position. WebKit has no CSS
 * scroll anchoring, so the app does it, here and only here:
 *
 * - A whole-page change (a zoom, a new width, the margin narrowing the
 *   column, blocks drawn or let go) runs as `change(reason, mutate)`: one
 *   anchor taken before, `mutate` run, the anchor read again and the
 *   scroller written once. Nested changes join the outer one.
 * - A box that changes size by itself (a picture loading, a plugin's
 *   frame) is `watch`ed: the owner's one ResizeObserver re-anchors to the
 *   reading anchor it holds - an absolute position, so a second reason for
 *   the same movement (WKWebView reports a box grown by the zoom) finds
 *   nothing left to do.
 * - Deliberate moves (the caret followed, a find, a jump) are `moveTo` /
 *   `moveBy`, at once or gliding; `guard` takes back the engine's own
 *   scroll as an editor takes the focus, until the reader's next input.
 *
 * Its own writes are known (`ownScroll`), so code that follows the scroll
 * (the reading place, a split view's other pane) can tell them apart.
 */

export type ChangeReason = "zoom" | "margin" | "draw" | "show";

/** Changes that come of the page's own drawing (a diagram or formula
 *  rendered, blocks drawn as they come near): in a session (`begin`) they
 *  wait for its end in the frame loop - a live pinch lays out the blocks
 *  it was given, by their places among the editor's children. */
const WAITS_FOR_SESSION: ReadonlySet<ChangeReason> = new Set(["draw"]);

/** How a session lands (`begin`'s end): `mutate` (the zoom set, the
 *  pinch's rule taken off) run in the page's next frame, with `anchor`
 *  held, the frame's waiting drawing laid out with it. */
export interface Landing {
  mutate: () => void;
  anchor?: Anchor;
}

/** Why the owner wrote: holding a place through a change, a deliberate
 *  move, following a linked scroller, or following writing as it comes. */
export type WriteReason = "hold" | "move" | "link" | "follow";

export interface OwnedScroller {
  /** The blocks the reading anchor is one of (the editor's root). */
  blocks: () => Element | null;
  /** A block about to change as it is drawn: never the anchor. */
  changing?: (el: Element) => boolean;
  /** The editor in it scrolls itself as it takes the focus, and only as
   *  asked (CodeMirror): a guard has nothing to take back. */
  ownFocus?: boolean;
  /** Pulled past an end (an elastic stretch drawn by the page); its end
   *  is told with `stretchEnded`. */
  stretched?: () => boolean;
}

export class ScrollOwner {
  readonly scroller: HTMLElement;
  /** What watches this scroller on others' behalf (what is drawn as it
   *  nears the screen): taken down as it stops being owned. */
  readonly scope = new Scope("scroller");
  private readonly shape: OwnedScroller;
  /** The reading anchor, as last seen at rest. */
  private held: Anchor | null = null;
  /** The position this owner last wrote, and why. */
  private own: number | null = null;
  /** The position the last scroll event was heard at. */
  private heardTop: number;
  private ownWhy: WriteReason = "hold";
  private depth = 0;
  /** Sessions open (`begin`): the frame loop waits for their end. */
  private sessions = 0;
  private guardTop: number | null = null;
  private guardInput = 0;
  /** The guard takes back every scroll, not just a reveal of the focus. */
  private guardAll = false;
  /** Sessions ended with a landing, waiting for the frame. */
  private readonly landings: Landing[] = [];
  /** The page's one frame of drawing by what is on screen. */
  private readonly loop = new FrameLoop({
    paused: () =>
      this.sessions > 0 || !!this.shape.stretched?.() || this.stretched(),
    held: (write) => this.change("draw", write),
    frame: (pass) => this.framed(pass),
    prologue: () => this.prologues.publish(),
  });
  /** What runs before each frame's jobs read (beforeEachFrame). */
  private readonly prologues = createSubscribers();
  private readonly rest = new ScrollRest((job) => this.loop.ask(job));

  constructor(scroller: HTMLElement, shape: OwnedScroller) {
    this.scroller = scroller;
    this.shape = shape;
    this.heardTop = scroller.scrollTop;
    scroller.addEventListener("scroll", this.scrolled, { passive: true });
  }

  stop(): void {
    this.rest.stop();
    this.scope.dispose();
    this.scroller.removeEventListener("scroll", this.scrolled);
    this.loop.stop();
    stopGlide(this.scroller);
  }

  /** Whether the scroller's position now is the one this owner wrote (for
   *  `why`, when given): a scroll heard for it is no reader's. */
  ownScroll(why?: WriteReason): boolean {
    return (
      this.own !== null &&
      this.scroller.scrollTop === this.own &&
      (why === undefined || why === this.ownWhy)
    );
  }

  /** Shown with a height, and not pulled past an end: what may be held. */
  private shown(): boolean {
    const s = this.scroller;
    if (s.clientHeight === 0) return false;
    if (this.shape.stretched?.()) return false;
    return !(
      s.scrollTop < 0 || s.scrollTop > s.scrollHeight - s.clientHeight + 0.5
    );
  }

  /** The anchor to hold now: the top at the top, else the reading block. */
  anchorNow(): Anchor | null {
    if (!this.shown()) return null;
    if (this.scroller.scrollTop <= 0) return { kind: "top" };
    const blocks = this.shape.blocks();
    if (!blocks) return null;
    const box = this.scroller.getBoundingClientRect();
    const el = stillBlock(blocks, box, this.shape.changing ?? (() => false));
    if (!el) return null;
    const top = el.getBoundingClientRect().top;
    return blockAnchor(el, blocks, Math.max(top, box.top), box.top);
  }

  /** Takes the reading anchor again (after the reader scrolled, or the
   *  page changed in a way that is not to be held: typing). */
  private take(): void {
    const now = this.anchorNow();
    if (now) this.held = now;
  }

  /** The document changed under the reader (an edit): the anchor is
   *  taken again once it is laid out, before the next size change. */
  edited(): void {
    this.loop.ask(this.retake);
  }

  private readonly retake: FrameJob = () => {
    if (!this.depth) this.take();
  };

  /**
   * `job` read in the page's next frame of drawing, with every other job
   * asked for by then; what they return is written together as one held
   * change (frame-loop.ts). Waits while a session is open, the page is
   * pulled past an end, or the window's islands move.
   */
  ask(job: FrameJob): void {
    this.loop.ask(job);
  }

  /** `before` run at the start of each of the page's frames of drawing,
   *  before any job reads: what the jobs rely on being current (an
   *  editor's selection read from the DOM). Returns the stop. */
  beforeEachFrame(before: () => void): () => void {
    return this.prologues.subscribe(before);
  }

  private scrolled = () => {
    this.rest.moved();
    // WebKitGTK reports a scroll as the page narrows with its position
    // unchanged; it comes before the resize round, so reading it as the
    // reader's would take the reflowed place as the one to hold. With
    // nothing held yet, it is the first place to hold all the same.
    const top = this.scroller.scrollTop;
    const still = top === this.heardTop && this.held !== null;
    this.heardTop = top;
    if (this.depth || still) return;
    if (this.own !== null && this.scroller.scrollTop === this.own) return;
    // The engine's own scroll while guarded (a focus revealing the caret):
    // taken back until the reader does something.
    if (this.guardTop !== null) {
      // A reveal of the focus, with no input of the reader's since.
      if (
        userInputs() === this.guardInput &&
        (this.guardAll || revealsFocus(this.scroller, this.guardTop))
      ) {
        this.write(this.guardTop);
        this.take();
        return;
      }
      this.guardTop = null;
    }
    this.own = null;
    this.take();
  };

  /** Whether the page moved within the last little while (ScrollRest). */
  moving(): boolean {
    return this.rest.moving();
  }

  /** `job` run in the page's frame once it rests: the one rest signal for
   *  what lets go of what is drawn far away. */
  atRest(job: FrameJob): void {
    this.rest.atRest(job);
  }

  /** A stretch past an end sprang back (elastic-overscroll.ts): what waited
   *  for it draws, and the page rests from now. */
  stretchEnded(): void {
    this.rest.moved();
    this.loop.resume();
  }

  /** Writes `top` (whole pixels, within the scroll range); the only
   *  assignment to a document scroller's position. */
  private write(top: number, why: WriteReason = "hold"): void {
    const s = this.scroller;
    this.ownWhy = why;
    const most = Math.max(0, s.scrollHeight - s.clientHeight);
    const to = Math.round(Math.min(most, Math.max(0, top)));
    if (Math.abs(to - s.scrollTop) >= 0.5) s.scrollTop = to;
    this.own = s.scrollTop;
    // A guard keeps the page where the owner last put it.
    if (this.guardTop !== null) this.guardTop = this.own;
    // Moved on purpose: what is read from here is held from here, frame by
    // frame of a glide, so a size change meanwhile holds this place.
    if (why !== "hold") this.take();
  }

  /** Puts `held` back at its line, in one write. */
  private settle(held: Anchor | null, rewrap: boolean): void {
    if (!held || !this.shown()) return;
    if (held.kind === "top") {
      this.write(0);
      this.held = held;
      return;
    }
    const top = this.scroller.getBoundingClientRect().top;
    const off = anchorOffset(held, top, rewrap);
    if (off === undefined) {
      this.take();
      return;
    }
    this.write(this.scroller.scrollTop + off);
    this.held =
      held.kind === "block" && rewrap ? (this.anchorNow() ?? held) : held;
  }

  /**
   * Runs `mutate`, anything that reflows the page, with `anchor` (else the
   * reading anchor as it is now) held where it is: one read before, one
   * after, one write. Inside another change, it joins it; drawing asked
   * for in a session waits for its end (WAITS_FOR_SESSION).
   */
  change(reason: ChangeReason, mutate: () => void, anchor?: Anchor): void {
    if (this.sessions && WAITS_FOR_SESSION.has(reason)) {
      this.loop.ask(jobOf(mutate));
      return;
    }
    if (this.depth) {
      mutate();
      return;
    }
    const held = anchor ?? this.anchorNow() ?? this.held;
    this.depth++;
    try {
      mutate();
    } finally {
      this.depth--;
    }
    this.settle(held, true);
    // Held now, outside the page's frame: the frame's own pass waits for
    // the next, measuring the page as this change left it.
    this.loop.changed();
  }

  /** Pulled past an end now: nothing is to be drawn or held. */
  stretched(): boolean {
    return this.scroller.clientHeight > 0 && !this.shown();
  }

  /**
   * A change over many frames that draws the page as it isn't laid out (a
   * pinch's preview, scaled on the compositor): nothing is held or taken
   * meanwhile - the scaled boxes would read as moved. Returns the end;
   * given a landing, the session lasts until the page's next frame lands
   * it (Landing), else the change that lands it holds the page.
   */
  begin(): (landing?: Landing) => void {
    // One begun as another's landing waits: that one lands first.
    while (this.landings.length) this.framed(() => {});
    this.depth++;
    this.sessions++;
    let ended = false;
    return (landing) => {
      if (ended) return;
      ended = true;
      if (landing) {
        this.landings.push(landing);
        this.loop.wake();
        return;
      }
      this.depth--;
      if (--this.sessions === 0) this.loop.resume();
    };
  }

  /** The frame's pass, or a session's landing in its place: one change,
   *  one write; the drawing that waited is the next frame's. */
  private framed(pass: () => void): void {
    const landing = this.landings.shift();
    if (!landing) {
      pass();
      return;
    }
    this.depth--;
    this.sessions--;
    this.change("zoom", landing.mutate, landing.anchor);
    // What waited is drawn next frame, at the page as landed.
    this.loop.resume();
    if (this.landings.length) this.loop.wake();
  }

  /** Puts `anchor` back at its line now, in one write, inside a change
   *  begun with `begin` (a pinch laid out live, frame by frame). */
  holdNow(anchor: Anchor): void {
    this.settle(anchor, true);
  }

  /** The reading anchor put back (shown again, after WebKit reset a
   *  hidden scroller, or at a new width or zoom while hidden). */
  restore(): void {
    this.settle(this.held, true);
  }

  /** The anchor held at rest, to keep or hand on (the reading place). */
  anchor(): Anchor | null {
    return this.held;
  }

  /** Holds `anchor` from now on, and puts it back at once if shown. */
  hold(anchor: Anchor): void {
    this.held = anchor;
    this.settle(anchor, false);
  }

  /** One round of size changes in this scroller: whatever derives from
   *  the sizes first, then the page held once. */
  heard(told: ReadonlyMap<Watched, ResizeObserverEntry>): void {
    let hold = false;
    let rewrap = false;
    let byHand = false;
    this.depth++;
    try {
      for (const [how, entry] of told) {
        how.resized?.(entry);
        if (how.holds === false) continue;
        if (how.byHand?.()) {
          byHand = true;
          continue;
        }
        hold = true;
        rewrap ||= !!how.rewraps;
      }
    } finally {
      this.depth--;
    }
    if (this.depth) return;
    if (hold) this.settle(this.held, rewrap);
    // The page moves with a hand resizing: what is read is where it went.
    if (byHand) this.take();
  }

  /** Scrolls to `top`, at once or in one eased glide of `glideFor`;
   *  `why` says whose move it is (a split view's follower, the writing
   *  followed) for those who tell their own moves apart. */
  moveTo(
    top: number | (() => number),
    glideFor?: DurationToken,
    why: WriteReason = "move",
  ): void {
    // A guard set just before (the keys taken, then a jump) stays: write
    // moves it to where this lands.
    if (glideFor)
      glide(this.scroller, top, (to) => this.write(to, why), glideFor);
    else {
      stopGlide(this.scroller);
      this.write(typeof top === "number" ? top : top(), why);
    }
  }

  /** Scrolls by `delta`, at once or gliding. */
  moveBy(delta: number, glideFor?: DurationToken): void {
    this.moveTo(this.scroller.scrollTop + delta, glideFor);
  }

  /**
   * Brings `at` (a box on screen: a caret's line, a match, a block) to
   * `align` in the scroller - the one way the page goes somewhere, for a
   * caret followed, a find, a link, the outline, a mode switch:
   * - "nearest": only once past an edge (the bottom less `foot`), as far
   *   as it takes to be `margin` clear of the top or `foot` of the bottom;
   * - "third" / "center" / "top" / "bottom": that line of the scroller
   *   (`margin` from the top or bottom edge); `ifHidden` leaves it where
   *   it is when already wholly in sight;
   * - `{ y }`: its top `y` px below the scroller's top.
   * `at` as a function is read again each frame of a glide: what is drawn
   * on the way (a long document's blocks) moves it, and the page lands
   * where it is then.
   */
  goTo(
    at: Box | (() => Box | null),
    align: Align,
    opts: {
      margin?: number;
      foot?: number;
      glide?: DurationToken;
      ifHidden?: boolean;
    } = {},
  ): void {
    const target = alignedTarget(this.scroller, at, align, opts);
    if (target) this.moveTo(target, opts.glide);
  }

  /** Runs `focus` with the page where the reader has it: a scroll the
   *  engine makes for it (WebKit revealing an editor's selection as it
   *  takes the focus, now or a frame on) is taken back until the reader's
   *  next input. `top`: where the reader had it, if not where it is.
   *  `all`: every scroll until then is the engine's (a window coming back,
   *  whose web view restores and reveals as it likes), not only one that
   *  brings the focus into sight. */
  guard(focus: () => void, top = this.scroller.scrollTop, all = false): void {
    focus();
    if (this.shape.ownFocus) return;
    this.guardAll = all;
    this.guardTop = top;
    this.guardInput = userInputs();
    if (this.scroller.scrollTop !== top) this.write(top);
    // Where the reader had it is the place held from now on.
    this.take();
  }
}

/** Makes `owner` the writer of `scroller`; returns the stop. */
export function ownScroller(
  scroller: HTMLElement,
  shape: OwnedScroller,
): () => void {
  const owner = new ScrollOwner(scroller, shape);
  setOwner(scroller, owner);
  return () => {
    owner.stop();
    forgetOwner(scroller, owner);
  };
}
