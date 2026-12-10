import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { textWithPositions } from "../../editor/text-positions";

/**
 * Maps grammar checking's plain-text offsets to document positions, which
 * also count node boundaries. Plain text suits a within-sentence word swap;
 * whole-passage edits must work in markdown or they lose formatting.
 */

/** Document position of the `offset`-th character of `parent`'s text as it
 *  reads (wordsOfNode). */
export function textOffsetToDocPos(
  parent: ProseNode,
  contentStart: number,
  offset: number,
): number | null {
  if (offset === 0) return contentStart; // no text leaf needed (empty block, block start)
  const { text, pos } = textWithPositions(parent, 0, parent.content.size);
  if (offset > text.length) return null;
  // After the character before it: the end of a bold's words is inside it.
  return contentStart + pos(offset - 1) + 1;
}

/**
 * UTF-16 offset of the `scalars`-th Unicode scalar value in `text`. Model
 * offsets count scalar values; JS indexing diverges after an astral char.
 */
export function scalarToUtf16Offset(text: string, scalars: number): number {
  let units = 0;
  let count = 0;
  for (const ch of text) {
    if (count === scalars) return units;
    units += ch.length;
    count++;
  }
  return units;
}
