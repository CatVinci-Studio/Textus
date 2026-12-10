/**
 * The zooms a step from the menu or the keyboard lands on, as a browser's
 * do: whole, familiar percentages, 100% among them. A pinch or a wheel
 * lands anywhere between; the next step from there is the next of these.
 */
export const ZOOM_STEPS = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
] as const;

/** Nearer than this to a step, a zoom is at it. */
const AT = 0.005;

/** The step after `zoom` going in (`by` 1) or out (-1); the last one at
 *  either end. */
export function zoomStep(zoom: number, by: 1 | -1): number {
  if (by > 0)
    return ZOOM_STEPS.find((step) => step > zoom + AT) ?? ZOOM_STEPS.at(-1)!;
  return (
    [...ZOOM_STEPS].reverse().find((step) => step < zoom - AT) ?? ZOOM_STEPS[0]
  );
}
