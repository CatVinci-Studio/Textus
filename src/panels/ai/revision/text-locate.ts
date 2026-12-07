import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { textWithPositions } from "../../../editor/text-positions";

/** The position range of `needle`'s single occurrence in a range's text as
 *  it reads (code without its backticks, bold without its stars; a line
 *  break or other inline leaf as a newline), or null if absent or repeated.
 *  The range must lie within one block: block separators aren't counted,
 *  and this doesn't check. */
export function locatePlainText(
  doc: ProseNode,
  from: number,
  to: number,
  needle: string,
): { from: number; to: number } | null {
  if (!needle) return null;
  const { text, pos } = textWithPositions(doc, from, to, "\n");
  const start = text.indexOf(needle);
  if (start === -1 || text.indexOf(needle, start + 1) !== -1) return null;
  // A match that takes any of a leaf takes all of it.
  return { from: pos(start), to: pos(start + needle.length - 1) + 1 };
}
