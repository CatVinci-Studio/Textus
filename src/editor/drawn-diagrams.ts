import type { Drawn } from "./mermaid-blocks";
import { BoundedCache } from "../utils/bounded-cache";

// Drawings shared by every editor: a tab made again (moved, or opened once
// more) shows its diagrams at once instead of their source, then a drawing.

/** A drawing: its SVG's text and its key's. */
const weigh = (key: string, drawn: Drawn) =>
  (key.length + drawn.svg.length) * 2;

/** What each of the two lookups keeps at most. */
export const DRAWINGS_BYTES = 16 * 1024 * 1024;

/** By what they were drawn for and their source. */
const byStyle = new BoundedCache<string, Drawn>({
  name: "diagrams: drawn by style",
  maxBytes: DRAWINGS_BYTES,
  weigh,
});
/** The last drawn of each source, whatever for: mostly the same drawings
 *  as `byStyle`, so it weighs little more. */
const latest = new BoundedCache<string, Drawn>({
  name: "diagrams: latest drawn",
  maxBytes: DRAWINGS_BYTES,
  weigh,
});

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
