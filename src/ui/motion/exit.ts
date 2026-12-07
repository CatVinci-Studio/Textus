import { createSubscribers } from "../../platform/utils/store";

/**
 * The one way an exit ends (an element's leaving animation or transition,
 * its own and its children's, a copy fading out): `done` once every one
 * running has finished - at once where nothing runs (motion reduced: the
 * tokens' durations are nil), and at once for every exit still running as
 * the window is hidden, where
 * animations wait for a frame that never comes. No timer guesses how long
 * an exit takes.
 */

function hidden(): boolean {
  return typeof document !== "undefined" && document.hidden;
}

/** The exits running, told as the window is hidden: heard only while
 *  there are some. */
const running = createSubscribers(() => {
  const told = () => {
    if (hidden()) running.publish();
  };
  document.addEventListener("visibilitychange", told);
  return () => document.removeEventListener("visibilitychange", told);
});

/** The finite animations running in `el` and its subtree: a loop inside
 *  (a spinner) never ends, and is no part of an exit. */
function runningExit(el: Element): Animation[] {
  return (el.getAnimations?.({ subtree: true }) ?? []).filter((animation) => {
    if (animation.playState !== "running") return false;
    const end = animation.effect?.getComputedTiming().endTime;
    return typeof end === "number" && Number.isFinite(end);
  });
}

/** Calls `done` once `el`'s exit has run (see above). Returns what lets go
 *  of it without `done` (the exit undone: it came back). */
export function whenGone(el: Element, done: () => void): () => void {
  const animations = runningExit(el);
  if (!animations.length || hidden()) {
    done();
    return () => {};
  }
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    unheard();
    done();
  };
  const unheard = running.subscribe(finish);
  void Promise.allSettled(animations.map((a) => a.finished)).then(finish);
  return () => {
    over = true;
    unheard();
  };
}

/** `el` taken out of the page once its exit has run. */
export function removeWhenGone(
  el: Element,
  remove: () => void = () => el.remove(),
): void {
  whenGone(el, remove);
}
