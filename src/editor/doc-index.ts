import type { Transaction } from "@milkdown/kit/prose/state";
import { AttrStep, type StepMap } from "@milkdown/kit/prose/transform";

/**
 * What a transaction wrote, worked out once for it and shared by every
 * plugin that asks (instead of each mapping each step's ranges by itself,
 * with its own cut-over past so many steps or ranges): the ranges of its
 * new document its steps wrote, and the same ranges in the document it
 * started from - each sorted, merged where they meet.
 *
 * One algorithm, no thresholds: the ranges so far are kept sorted and
 * apart, and each step maps all of them in one walk beside its own sorted
 * ranges (positions only grow, so the walk never goes back), then adds
 * what it wrote. A Replace All is one step (find/replace-each.ts) however
 * many matches it has, and so one walk.
 */
export interface Written {
  /** In the transaction's new document. */
  after: readonly [number, number][];
  /** In the document it started from. */
  before: readonly [number, number][];
}

type Range = [number, number];
/** A step map's ranges, read in its own direction: from, to and the new
 *  span's start and end. */
type MapRange = [number, number, number, number];

const written = new WeakMap<Transaction, Written>();

/** The ranges `tr` wrote (see Written), worked out once per transaction. */
export function writtenBy(tr: Transaction): Written {
  let found = written.get(tr);
  if (!found) written.set(tr, (found = work(tr)));
  return found;
}

function rangesOf(map: StepMap, back: boolean): MapRange[] {
  const out: MapRange[] = [];
  map.forEach((oldStart, oldEnd, newStart, newEnd) =>
    out.push(
      back
        ? [newStart, newEnd, oldStart, oldEnd]
        : [oldStart, oldEnd, newStart, newEnd],
    ),
  );
  return out;
}

/** `pos` through a map's sorted `ranges`, from range `j` on (every one
 *  before it ends before `pos`), as StepMap.map gives it; returns the
 *  position and the range to start the next, larger, position from. */
function mapFrom(
  ranges: readonly MapRange[],
  j: number,
  pos: number,
  assoc: number,
): [number, number] {
  for (; j < ranges.length; j++) {
    const [start, end, newStart, newEnd] = ranges[j];
    if (start > pos) break;
    if (pos <= end) {
      const side =
        start === end ? assoc : pos === start ? -1 : pos === end ? 1 : assoc;
      return [side < 0 ? newStart : newEnd, j];
    }
  }
  // Past range j - 1 (or before all): moved by what the ranges before added.
  const last = j > 0 ? ranges[j - 1] : null;
  return [last ? pos + (last[3] - last[1]) : pos, j];
}

/** Sorted, apart `ranges` through a map, in one walk. */
function mapAll(ranges: readonly Range[], map: readonly MapRange[]): Range[] {
  const out: Range[] = [];
  let j = 0;
  for (const [from, to] of ranges) {
    const [a, k] = mapFrom(map, j, from, -1);
    const [b] = mapFrom(map, k, to, 1);
    j = k;
    out.push([a, Math.max(a, b)]);
  }
  return out;
}

/** Two sorted lists as one, merged where they meet. */
function merge(a: readonly Range[], b: readonly Range[]): Range[] {
  const out: Range[] = [];
  let i = 0;
  let k = 0;
  while (i < a.length || k < b.length) {
    const next =
      k >= b.length || (i < a.length && a[i][0] <= b[k][0]) ? a[i++] : b[k++];
    const last = out[out.length - 1];
    if (last && next[0] <= last[1]) last[1] = Math.max(last[1], next[1]);
    else out.push([next[0], next[1]]);
  }
  return out;
}

/** What step `i` wrote, in the document after it (`back`: before it). */
function ownRanges(tr: Transaction, i: number, map: readonly MapRange[]) {
  const own: Range[] = map.map(([, , from, to]) => [from, to]);
  const step = tr.steps[i];
  // An attribute step (a code block's language) maps nothing: its node
  // counts, in either document.
  if (step instanceof AttrStep) own.push([step.pos, step.pos + 1]);
  return own;
}

function work(tr: Transaction): Written {
  const maps = tr.mapping.maps;
  let after: Range[] = [];
  for (let i = 0; i < maps.length; i++) {
    const map = rangesOf(maps[i] as StepMap, false);
    after = merge(mapAll(after, map), ownRanges(tr, i, map));
  }
  let before: Range[] = [];
  for (let i = maps.length - 1; i >= 0; i--) {
    const map = rangesOf(maps[i] as StepMap, true);
    before = merge(mapAll(before, map), ownRanges(tr, i, map));
  }
  return { after, before };
}
