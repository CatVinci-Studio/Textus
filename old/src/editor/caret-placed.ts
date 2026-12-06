import type { Transaction } from "@milkdown/kit/prose/state";

/**
 * The caret put somewhere by the app (a heading picked in the outline),
 * not moved by the writer: what answers a writer's pause there - an inline
 * completion, whose words would push the page down under the heading the
 * reader just went to - waits for the writer's own next move.
 */
const META = "textus-caret-placed";

export function markCaretPlaced<T extends Transaction>(tr: T): T {
  tr.setMeta(META, true);
  return tr;
}

export const caretPlaced = (tr: Transaction): boolean =>
  tr.getMeta(META) === true;
