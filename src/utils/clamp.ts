/** `value` held between `low` and `high`; `low` where they cross (a box
 *  bigger than its room keeps its start in view). */
export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}
