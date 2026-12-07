import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { codeEnds, isCodeSpan } from "./marks/code-source";
import { isSpan, spanEnds, wordsIn } from "./marks/span-source";
import { isInlineMath, mathEnds } from "./math/math-source";

/** Text out of a document, and where each of its characters stands. */
export interface TextPositions {
  text: string;
  /** The document position of the character at `index` (< text.length). */
  pos(index: number): number;
  /** The first character at or after document position `p`; text.length
   *  when none is. */
  indexAt(p: number): number;
}

/** The part of the text node at `pos` that is in [from, to) and is words:
 *  not code's backticks, nor a span's or a formula's delimiters. */
function wordRange(
  node: ProseNode,
  pos: number,
  parent: ProseNode | null,
  from: number,
  to: number,
): [number, number] {
  let a = Math.max(pos, from);
  let b = Math.min(pos + node.nodeSize, to);
  if (parent && isCodeSpan(parent)) {
    const { open, close } = codeEnds(node.text ?? "");
    a = Math.max(a, pos + open);
    b = Math.min(b, pos + node.nodeSize - close);
  } else if (parent) {
    const [start, end] = wordsIn(parent, node);
    a = Math.max(a, pos + start);
    b = Math.min(b, pos + end);
  }
  return [a, b];
}

/**
 * The text in [from, to) as it reads: what `textBetween` gives, without
 * code's backticks and a span's or a formula's delimiters. For what is
 * counted, shown or sent as the document's words; a link stays its source.
 */
export function wordsBetween(
  doc: ProseNode,
  from: number,
  to: number,
  blockSeparator = "",
  leafText: string | ((leaf: ProseNode) => string) = "",
): string {
  let text = "";
  let first = true;
  doc.nodesBetween(from, to, (node, pos, parent) => {
    let own = "";
    if (node.isText) {
      const [a, b] = wordRange(node, pos, parent, from, to);
      if (b > a) own = node.text!.slice(a - pos, b - pos);
    } else if (node.isLeaf) {
      own =
        typeof leafText === "function"
          ? leafText(node)
          : leafText || (node.type.spec.leafText?.(node) ?? "");
    }
    if (
      blockSeparator &&
      node.isBlock &&
      ((node.isLeaf && own) || node.isTextblock)
    ) {
      if (first) first = false;
      else text += blockSeparator;
    }
    text += own;
    return true;
  });
  return text;
}

/** All of `node`'s text as it reads (wordsBetween). */
export const wordsOfNode = (node: ProseNode): string =>
  wordsBetween(node, 0, node.content.size);

/** How many characters open and close an inline node that holds its
 *  delimiters; null for any other node, or one whose delimiters are damaged. */
function heldEnds(node: ProseNode): { open: number; close: number } | null {
  if (isCodeSpan(node)) return codeEnds(node.textContent);
  if (isInlineMath(node)) return mathEnds(node);
  const size = isSpan(node) ? spanEnds(node) : null;
  return size === null ? null : { open: size, close: size };
}

/**
 * Where a position kept by a version before 1.5.0 is now. Bold, inline
 * code and formulas then held their words alone; their delimiters are text
 * in the document since, so every place after one moved on by its length.
 * A place at a node's edge stays beside its words.
 */
export function fromLegacyPos(doc: ProseNode, pos: number): number {
  let shift = 0;
  const delims: { from: number; size: number; opens: boolean }[] = [];
  doc.descendants((node, at) => {
    const ends = node.isInline && !node.isText ? heldEnds(node) : null;
    if (!ends) return true;
    delims.push(
      { from: at + 1, size: ends.open, opens: true },
      {
        from: at + node.nodeSize - 1 - ends.close,
        size: ends.close,
        opens: false,
      },
    );
    return true;
  });
  delims.sort((a, b) => a.from - b.from);
  for (const delim of delims) {
    const was = delim.from - shift;
    // Before an opening delimiter, or up to a closing one: here.
    if (delim.opens ? pos < was : pos <= was) break;
    shift += delim.size;
  }
  return Math.min(pos + shift, doc.content.size);
}

/** The text in [from, to) and where each character stands, kept as one
 *  entry per text node (where it starts in the text and in the document),
 *  not one per character. Unlike textBetween, nothing between text nodes
 *  (an enclosure's edge, a leaf) adds characters, unless `leaf` is given:
 *  one character each leaf reads as. Inline code reads as its code and a
 *  span as what it holds, their backticks and delimiters left out. */
export function textWithPositions(
  doc: ProseNode,
  from: number,
  to: number,
  leaf = "",
): TextPositions {
  const starts: number[] = [];
  const at: number[] = [];
  const parts: string[] = [];
  let length = 0;
  const add = (a: number, text: string) => {
    starts.push(length);
    at.push(a);
    parts.push(text);
    length += text.length;
  };
  doc.nodesBetween(from, to, (node, pos, parent) => {
    if (leaf && node.isLeaf && !node.isText && pos >= from) add(pos, leaf);
    if (!node.isText || !node.text) return true;
    const [a, b] = wordRange(node, pos, parent, from, to);
    if (b > a) add(a, node.text.slice(a - pos, b - pos));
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
