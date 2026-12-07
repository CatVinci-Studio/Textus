/** How many changes each open document still has to decide, by path and by
 *  who keeps them, as each reports its own, so closing the document can
 *  say they are kept. */
const counts = new Map<string, Map<string, number>>();

export function reportUndecided(
  path: string,
  from: string,
  count: number,
): void {
  const now = counts.get(path) ?? new Map<string, number>();
  if (count > 0) now.set(from, count);
  else now.delete(from);
  // None left to decide: nothing kept for it.
  if (now.size === 0) counts.delete(path);
  else counts.set(path, now);
}

/** Its document closed: the next one opened there reports afresh. */
export function forgetUndecided(path: string): void {
  counts.delete(path);
}

export function undecidedIn(path: string): number {
  let sum = 0;
  for (const count of counts.get(path)?.values() ?? []) sum += count;
  return sum;
}
