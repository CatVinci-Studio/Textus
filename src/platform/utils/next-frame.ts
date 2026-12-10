/** Resolves on the next animation frame: after React's commit and the
 *  layout it brings. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
