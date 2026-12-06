/** One step through two sequences along their longest common subsequence:
 *  an item both keep, one only `a` has, or one only `b` has. */
type LcsStep = "same" | "delete" | "insert";

/** The most cells a table may have (items of `a` times items of `b`): past
 *  that a diff costs more than it shows, and callers treat the whole as
 *  one change. */
export const LCS_MAX_CELLS = 250_000;

/**
 * The steps from `a` to `b` (lengths `n`, `m`, compared by `same(i, j)`)
 * along a longest common subsequence; null when the table would pass
 * LCS_MAX_CELLS. Where both ways keep as much, `prefer` says which comes
 * first: "delete" lists `a`'s side of a change before `b`'s.
 */
export function lcsSteps(
  n: number,
  m: number,
  same: (i: number, j: number) => boolean,
  prefer: "delete" | "insert",
): LcsStep[] | null {
  if (n * m > LCS_MAX_CELLS) return null;
  // keep[i][j]: the common length of a[i..] and b[j..].
  const keep = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      keep[i][j] = same(i, j)
        ? keep[i + 1][j + 1] + 1
        : Math.max(keep[i + 1][j], keep[i][j + 1]);
  const steps: LcsStep[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && same(i, j)) {
      steps.push("same");
      i++;
      j++;
    } else if (j >= m) {
      steps.push("delete");
      i++;
    } else if (i >= n) {
      steps.push("insert");
      j++;
    } else if (
      prefer === "delete"
        ? keep[i + 1][j] >= keep[i][j + 1]
        : keep[i][j + 1] < keep[i + 1][j]
    ) {
      steps.push("delete");
      i++;
    } else {
      steps.push("insert");
      j++;
    }
  }
  return steps;
}

/** The steps for a change too large to diff: all of `a`, then all of `b`. */
export function wholeChange(n: number, m: number): LcsStep[] {
  return [
    ...new Array<LcsStep>(n).fill("delete"),
    ...new Array<LcsStep>(m).fill("insert"),
  ];
}

/** How many items `a` and `b` share at their start, and then at their end
 *  (never overlapping the start): the changed middle lies between. */
export function sharedEnds<T>(
  a: ArrayLike<T>,
  b: ArrayLike<T>,
  same: (x: T, y: T) => boolean = (x, y) => x === y,
): { start: number; end: number } {
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && same(a[start], b[start])) start++;
  let end = 0;
  while (
    end < most - start &&
    same(a[a.length - 1 - end], b[b.length - 1 - end])
  )
    end++;
  return { start, end };
}

/**
 * lcsSteps for sequences of keys of any length. The ends both share are
 * kept first, so the table is only as big as the changed middle. A middle
 * still past LCS_MAX_CELLS is one whole change, or, when `anchored`, split
 * at the keys each side has just once, kept in order (a patience diff),
 * and each gap between them diffed the same way: a long document changed
 * in many places then shows those places, not the whole of it as one.
 */
export function keySteps(
  a: readonly string[],
  b: readonly string[],
  prefer: "delete" | "insert",
  anchored = false,
): LcsStep[] {
  const { start, end } = sharedEnds(a, b);
  const midA = a.slice(start, a.length - end);
  const midB = b.slice(start, b.length - end);
  const steps = new Array<LcsStep>(start).fill("same");
  const middle =
    lcsSteps(midA.length, midB.length, (i, j) => midA[i] === midB[j], prefer) ??
    (anchored
      ? anchoredSteps(midA, midB, prefer)
      : wholeChange(midA.length, midB.length));
  for (const step of middle) steps.push(step);
  for (let k = 0; k < end; k++) steps.push("same");
  return steps;
}

function anchoredSteps(
  a: readonly string[],
  b: readonly string[],
  prefer: "delete" | "insert",
): LcsStep[] {
  const anchors = uniqueAnchors(a, b);
  if (anchors.length === 0) return wholeChange(a.length, b.length);
  const steps: LcsStep[] = [];
  let i = 0;
  let j = 0;
  for (const [ai, bj] of [...anchors, [a.length, b.length]]) {
    const gap = keySteps(a.slice(i, ai), b.slice(j, bj), prefer, true);
    for (const step of gap) steps.push(step);
    if (ai < a.length) steps.push("same");
    i = ai + 1;
    j = bj + 1;
  }
  return steps;
}

/** The pairs [i, j] where a[i] = b[j] and each occurs once on its side,
 *  as many as keep their order on both (longest increasing run of j). */
function uniqueAnchors(
  a: readonly string[],
  b: readonly string[],
): [number, number][] {
  const count = (keys: readonly string[]) => {
    const at = new Map<string, number>();
    keys.forEach((key, i) => at.set(key, at.has(key) ? -1 : i));
    return at;
  };
  const inA = count(a);
  const inB = count(b);
  const pairs: [number, number][] = [];
  a.forEach((key, i) => {
    const j = inB.get(key) ?? -1;
    if (inA.get(key) === i && j >= 0) pairs.push([i, j]);
  });
  // Patience sorting: tails[k] ends the best run of length k + 1.
  const tails: number[] = [];
  const before = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, j], p) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < j) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) before[p] = tails[lo - 1];
    tails[lo] = p;
  });
  const run: [number, number][] = [];
  for (let p = tails.at(-1) ?? -1; p >= 0; p = before[p]) run.push(pairs[p]);
  return run.reverse();
}
