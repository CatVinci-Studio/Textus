/**
 * Whether the selection is inside or right beside the node's bounds, so its
 * syntax stays shown (and deletable) with the caret just outside. Every
 * reveal uses this one predicate, or two of them would overlap.
 */
export function cursorTouches(
  selection: { from: number; to: number },
  from: number,
  to: number,
): boolean {
  return selection.from <= to && selection.to >= from;
}
