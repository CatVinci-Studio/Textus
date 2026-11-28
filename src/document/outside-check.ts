/** How often the shown documents' times are read while the window shows. */
export const WATCH_MS = 1500;
/** The same for a document on a network drive, where each read is a round
 *  trip to the share: still checked on focus, as its tab comes to the
 *  front and before a save, which is where a conflict matters. */
export const WATCH_NETWORK_MS = 10_000;

/** Of the tabs shown, those whose file is due a routine check at `now`:
 *  every one on a local disk, one on a network drive (`far`) once
 *  WATCH_NETWORK_MS has passed since its last check (`checked`). */
export function dueForCheck(
  tabs: readonly { id: string; path: string | null }[],
  checked: ReadonlyMap<string, number>,
  now: number,
  far: (path: string) => boolean,
): Set<string> {
  return new Set(
    tabs
      .filter(
        ({ path }) =>
          path !== null &&
          (!far(path) ||
            now - (checked.get(path) ?? -Infinity) >= WATCH_NETWORK_MS),
      )
      .map((tab) => tab.id),
  );
}
