import type { FrameJob } from "./frame-loop";
import { ownerOf } from "./owners";
import type { Anchor } from "./anchor";
import type { ChangeReason, ScrollOwner } from "./scroll-owner";

// Changes asked of scroll owners from outside one (scroll-owner.ts): a
// change to several at once, and drawing in a page's next frame.

/** Each mutation as one frame job: asked for twice, it runs once. */
const asJob = new WeakMap<() => void, FrameJob>();
export function jobOf(mutate: () => void): FrameJob {
  let job = asJob.get(mutate);
  if (!job) asJob.set(mutate, (job = () => mutate));
  return job;
}

/** One change for several scrollers (panes zoomed together): each holds
 *  its own anchor (`anchors`, else its reading one), `mutate` runs once,
 *  then all are read and written. */
export function changeAll(
  holders: readonly ScrollOwner[],
  reason: ChangeReason,
  mutate: () => void,
  anchors: ReadonlyMap<ScrollOwner, Anchor> = new Map(),
): void {
  const [first, ...rest] = holders;
  if (!first) {
    mutate();
    return;
  }
  // Nested: each takes its anchor before the next one's change starts.
  const run = rest.reduceRight<() => void>(
    (inner, owner) => () => owner.change(reason, inner, anchors.get(owner)),
    mutate,
  );
  first.change(reason, run, anchors.get(first));
}

/** Runs `mutate` (views drawn, let go, made anew) in the page's next
 *  frame (frame-loop.ts), with the frame's other drawing, the page around
 *  `el` held still by its owner; at once outside one. The same `mutate`
 *  asked for again before then runs once. */
export function drawInFrame(
  el: Element | null | undefined,
  mutate: () => void,
): void {
  const owner = ownerOf(el);
  if (!owner) {
    mutate();
    return;
  }
  owner.ask(jobOf(mutate));
}
