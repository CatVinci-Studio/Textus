import type { Node as ProseNode } from "@milkdown/kit/prose/model";

/** The starts of a document's top-level blocks, built the first time a
 *  document is asked about (every edit makes a new one): finding a block by
 *  position is then a binary search, not ProseMirror's walk over them. */
const startsOf = new WeakMap<ProseNode, number[]>();

export function topLevelStarts(doc: ProseNode): number[] {
  let starts = startsOf.get(doc);
  if (!starts) {
    const built: number[] = [];
    doc.forEach((_node, pos) => built.push(pos));
    startsOf.set(doc, built);
    starts = built;
  }
  return starts;
}

/** The index of the top-level block holding `pos` (the last one starting
 *  at or before it). */
export function topLevelIndex(doc: ProseNode, pos: number): number {
  const starts = topLevelStarts(doc);
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= pos) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** `doc.nodesBetween(from, to, f)`, the same nodes in the same order, from
 *  the first top-level block it reaches: ProseMirror walks every block
 *  before it, which a change of thousands of ranges pays for each. */
export function nodesBetween(
  doc: ProseNode,
  from: number,
  to: number,
  f: (
    node: ProseNode,
    pos: number,
    parent: ProseNode | null,
    index: number,
  ) => boolean | void,
): void {
  if (doc.childCount === 0) return;
  const starts = topLevelStarts(doc);
  for (let i = topLevelIndex(doc, from); i < starts.length; i++) {
    const pos = starts[i];
    if (pos >= to) break;
    const child = doc.child(i);
    if (
      pos + child.nodeSize > from &&
      f(child, pos, doc, i) !== false &&
      child.content.size
    ) {
      const inner = pos + 1;
      child.nodesBetween(
        Math.max(0, from - inner),
        Math.min(child.content.size, to - inner),
        f,
        inner,
      );
    }
  }
}
