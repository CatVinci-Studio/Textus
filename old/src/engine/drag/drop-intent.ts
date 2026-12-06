/**
 * Which place a drag means, given the one under the pointer: a place is
 * taken once the pointer has rested on it a moment (longer for one that
 * opens a new island), and not while the pointer is sweeping past - so the
 * layout doesn't flicker through every place on the way, and snaps to the
 * one aimed at.
 */

/** How long the pointer rests on a place before it is taken (ms). */
const DWELL = 90;
/** The same for a place that opens a new island, the dearer change. */
const SPLIT_DWELL = 150;
/** Faster than this (px per ms) the pointer is passing through. */
const SWEEPING = 1.5;

interface DropIntent {
  /**
   * The place under the pointer is `key` (null: none; `opens`: it opens a
   * new island). Returns the place to show now, and when to ask again if
   * the answer may change without the pointer moving.
   */
  settle(
    key: string | null,
    opens: boolean,
    x: number,
    y: number,
    now?: number,
  ): { shown: string | null; again?: number };
  /** The place shown. */
  readonly shown: string | null;
}

export function dropIntent(): DropIntent {
  let shown: string | null = null;
  let aiming: { key: string | null; since: number; opens: boolean } | null =
    null;
  let last: { x: number; y: number; at: number } | null = null;
  return {
    get shown() {
      return shown;
    },
    settle(key, opens, x, y, now = performance.now()) {
      const speed = last
        ? Math.hypot(x - last.x, y - last.y) / Math.max(1, now - last.at)
        : 0;
      last = { x, y, at: now };
      if (key === shown) {
        aiming = null;
        return { shown };
      }
      if (!aiming || aiming.key !== key) aiming = { key, since: now, opens };
      // Sweeping past: the place in hand stays, the clock starts again.
      if (speed > SWEEPING) {
        aiming.since = now;
        return { shown, again: aiming.opens ? SPLIT_DWELL : DWELL };
      }
      const wait = (aiming.opens ? SPLIT_DWELL : DWELL) - (now - aiming.since);
      if (wait > 0) return { shown, again: wait };
      shown = key;
      aiming = null;
      return { shown };
    },
  };
}

/** The dwells being waited out: each a check due once the pointer has
 *  rested long enough. */
const due = new Set<ReturnType<typeof setTimeout>>();

/** Runs `check` once a dwell's `again` ms are out (the `again` a settle
 *  answers). Returns what cancels it: a move that asks again, the drag's
 *  end. */
export function dwellAgain(check: () => void, again: number): () => void {
  const timer = setTimeout(() => {
    due.delete(timer);
    check();
  }, again);
  due.add(timer);
  return () => {
    clearTimeout(timer);
    due.delete(timer);
  };
}

/** Whether a dwell is still being waited out. */
export const dwelling = (): boolean => due.size > 0;

// The dev server's tests wait for a dwell to run out (e2e/helpers.ts
// restedOn), not for a guess at how long it takes.
if (import.meta.env.DEV && typeof window !== "undefined")
  window.__devDwelling = dwelling;

/** How long a drag come onto the documents rests on the edge it entered by
 *  before that edge opens an island (ms): crossing it on the way in is
 *  quicker, and the islands making room for a moment flashed. */
export const ENTRY_EDGE_DWELL = 300;
/** A hand resting there may still drift this far (px). */
const ENTRY_EDGE_SLACK = 8;

/**
 * Whether an edge reached from outside the documents (the sidebar, a file
 * manager) is taken yet: once the pointer has rested on it, within a little
 * drift, for ENTRY_EDGE_DWELL. `again`: when to ask once more if it rests.
 */
export function entryDwell() {
  let resting: { key: string; x: number; y: number; since: number } | null =
    null;
  return {
    settle(
      key: string,
      x: number,
      y: number,
      now = performance.now(),
    ): { taken: boolean; again?: number } {
      if (
        !resting ||
        resting.key !== key ||
        Math.hypot(x - resting.x, y - resting.y) > ENTRY_EDGE_SLACK
      )
        resting = { key, x, y, since: now };
      const wait = ENTRY_EDGE_DWELL - (now - resting.since);
      if (wait > 0) return { taken: false, again: wait };
      resting = null;
      return { taken: true };
    },
    reset() {
      resting = null;
    },
  };
}
