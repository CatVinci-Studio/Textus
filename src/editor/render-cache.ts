import { BoundedCache } from "../platform/utils/bounded-cache";
import type { Scope } from "../platform/utils/scope";

/**
 * What the document's renderers drew - formulas, sanitized HTML, diagrams,
 * embedded notes - kept in one cache under one byte budget, shared by
 * every editor: what was drawn longest ago goes first, whichever renderer
 * drew it, and the memory table has one line for all of it. Each renderer
 * keeps its drawings under its own kind (`renders(kind)`); a key is only
 * ever its own kind's.
 */

/** All the renderers keep together, at most. */
export const RENDERS_BYTES = 40 * 1024 * 1024;

/** A drawing's weight: its text (two bytes a character); anything else
 *  at a small fixed cost. */
function weighValue(value: unknown): number {
  if (typeof value === "string") return value.length * 2;
  if (value && typeof value === "object") {
    const { svg, html } = value as { svg?: unknown; html?: unknown };
    const text = typeof svg === "string" ? svg : html;
    if (typeof text === "string") return text.length * 2 + 32;
  }
  return 32;
}

const drawn = new BoundedCache<string, unknown>({
  name: "renderers: drawn",
  maxBytes: RENDERS_BYTES,
  weigh: (key, value) => key.length * 2 + weighValue(value),
});

export interface Renders<V> {
  has(key: string): boolean;
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  delete(key: string): void;
  /** Every drawing of this kind let go. */
  clear(): void;
}

/** The drawings of `kind` (`"math"`, `"html"`, ...). With `owner` (an
 *  editor's own drawings), they go as it does. */
export function renders<V>(kind: string, owner?: Scope): Renders<V> {
  const prefix = `${kind}\u0000`;
  const view: Renders<V> = {
    has: (key) => drawn.has(prefix + key),
    get: (key) => drawn.get(prefix + key) as V | undefined,
    set: (key, value) => drawn.set(prefix + key, value),
    delete: (key) => {
      drawn.delete(prefix + key);
    },
    clear: () => {
      for (const key of [...drawn.keys()])
        if (key.startsWith(prefix)) drawn.delete(key);
    },
  };
  owner?.add(view.clear);
  return view;
}

let editors = 0;

/** A kind of its own for one editor's drawings (`kind` and a number). */
export function ownKind(kind: string): string {
  return `${kind}#${++editors}`;
}
