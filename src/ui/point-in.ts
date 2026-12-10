/** A point on screen, measured from `root`'s corner. */
export function pointIn(
  root: HTMLElement,
  x: number,
  y: number,
): { x: number; y: number } {
  const r = root.getBoundingClientRect();
  return { x: x - r.left, y: y - r.top };
}
