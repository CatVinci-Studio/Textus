import type { Drawn } from "./mermaid-blocks";
import { renders } from "./render-cache";

// Drawings shared by every editor: a tab made again (moved, or opened once
// more) shows its diagrams at once instead of their source, then a drawing.

/** By what they were drawn for and their source (render-cache.ts). */
const byStyle = renders<Drawn>("diagram");
/** The last drawn of each source, whatever for: mostly the same drawings
 *  as `byStyle`, so it weighs little more. */
const latest = renders<Drawn>("diagram: latest");

/** Keeps `drawn`, the drawing of the source kept under `key`. */
export function keepDrawing(key: string, drawn: Drawn): void {
  byStyle.set(`${drawn.style}\n${key}`, drawn);
  latest.set(key, drawn);
}

/** A drawing of `key` made for one of `styles`, if one is kept. */
export function drawingFor(
  key: string,
  styles: readonly string[],
): Drawn | undefined {
  for (const style of styles) {
    const drawn = byStyle.get(`${style}\n${key}`);
    if (drawn) return drawn;
  }
  return undefined;
}

/** The last drawing of `key`, for an editor that can't yet say what it
 *  draws for (it isn't laid out): its first pass replaces one that differs. */
export function lastDrawing(key: string): Drawn | undefined {
  return latest.get(key);
}
