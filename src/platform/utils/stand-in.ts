// Tests only: a partial fake (a rect list, an event, an editor view with just
// the parts the code under test reads) passed where the full type is asked
// for. The one place a test double is cast; production code never imports
// this (scripts/check-code-shape.mjs refuses it).

/** `value`, typed as the `T` it stands in for. */
export function standIn<T>(value: unknown): T {
  // cast: the double holds only what the test exercises.
  return value as T;
}
