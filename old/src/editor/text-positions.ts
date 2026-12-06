import type { Node as ProseNode } from "@milkdown/kit/prose/model";

/** Text out of a document, and where each of its characters stands. */
export interface TextPositions {
  text: string;
  /** The document position of the character at `index` (< text.length). */
  pos(index: number): number;
  /** The first character at or after document position `p`; text.length
   *  when none is. */
  indexAt(p: number): number;
}

/** The text in [from, to) and where each character stands, kept as one
 *  entry per text node (where it starts in the text and in the document),
 *  not one per character. Unlike textBetween, nothing between text nodes
 *  (an enclosure's edge, a leaf) adds characters. */
export function textWithPositions(
  doc: ProseNode,
  from: number,
  to: number,
): TextPositions {
  const starts: number[] = [];
  const at: number[] = [];
  const parts: string[] = [];
  let length = 0;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !node.text) return true;
    const a = Math.max(pos, from);
    const b = Math.min(pos + node.nodeSize, to);
    if (b <= a) return true;
    starts.push(length);
    at.push(a);
    parts.push(node.text.slice(a - pos, b - pos));
    length += b - a;
    return true;
  });
  const text = parts.join("");
  /** The last run starting at or before text index `i`. */
  const runOf = (i: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const runLength = (k: number) =>
    (k + 1 < starts.length ? starts[k + 1] : length) - starts[k];
  return {
    text,
    pos: (index) => {
      const k = runOf(index);
      return at[k] + index - starts[k];
    },
    indexAt: (p) => {
      // The first run ending after `p`.
      let lo = 0;
      let hi = starts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (at[mid] + runLength(mid) <= p) lo = mid + 1;
        else hi = mid;
      }
      if (lo === starts.length) return length;
      return starts[lo] + Math.max(0, p - at[lo]);
    },
  };
}
