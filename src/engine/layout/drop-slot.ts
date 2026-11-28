/**
 * Where tabs dropped together at a slot of a row land: side by side, in
 * the order dropped, just where the slot was shown - between the row's
 * other tabs, those of the group already in the row leaving their places.
 * Placed one at a time (each opens in turn), so each is put right after
 * one fixed tab of the row: the last of its others before the slot.
 */

/** The tab of `row` the group dropped at slot `at` (among all the row's
 *  tabs, as shown) stands right after; null: the row's start. `moving`:
 *  tabs of the group, which leave their places. */
export function anchorAt(
  row: readonly string[],
  at: number,
  moving: readonly string[],
): string | null {
  const before = row.slice(0, at).filter((id) => !moving.includes(id));
  return before[before.length - 1] ?? null;
}

/** Where among `row`'s tabs but `tabId` it goes to stand right after
 *  `after` (null: first); at the end if `after` has gone. */
export function indexAfter(
  row: readonly string[],
  tabId: string,
  after: string | null,
): number {
  const rest = row.filter((id) => id !== tabId);
  if (after === null) return 0;
  const at = rest.indexOf(after);
  return at < 0 ? rest.length : at + 1;
}
