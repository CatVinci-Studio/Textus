import type { Drawn } from "./mermaid-blocks";
import { renders } from "./render-cache";

// Drawings shared by every editor: a tab made again (moved, or opened once
// more) shows its diagrams at once instead of their source, then a drawing.

/** By what they were drawn for and their source (render-cache.ts): each
 *  drawing is kept, and weighed, once. */
const byStyle = renders<Drawn>("diagram");
/** What the last drawing of each source was drawn for: a name, not a
 *  second copy of it. */
const latestStyle = renders<string>("diagram: latest");

const keyOf = (style: string, key: string) => `${style}\n${key}`;

/** Keeps `drawn`, the drawing of the source kept under `key`. */
export function keepDrawing(key: string, drawn: Drawn): void {
  byStyle.set(keyOf(drawn.style, key), drawn);
  latestStyle.set(key, drawn.style);
}

/** A drawing of `key` made for one of `styles`, if one is kept. */
export function drawingFor(
  key: string,
  styles: readonly string[],
): Drawn | undefined {
  for (const style of styles) {
    const drawn = byStyle.get(keyOf(style, key));
    if (drawn) return drawn;
  }
  return undefined;
}

/** The last drawing of `key`, for an editor that can't yet say what it
 *  draws for (it isn't laid out): its first pass replaces one that differs. */
export function lastDrawing(key: string): Drawn | undefined {
  const style = latestStyle.get(key);
  return style === undefined ? undefined : byStyle.get(keyOf(style, key));
}
