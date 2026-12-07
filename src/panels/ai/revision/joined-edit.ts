import { textParagraphs } from "../../../editor/markdown/doc-blocks";
import type { EditProposal } from "../types";
import { isPicture } from "./markdown-forms";

/** A pending picture whose paragraph an accepted rewrite replaced, moved to
 *  the new text's nth paragraph (or its last). Null when there's none. */
export function reanchoredPicture(
  picture: EditProposal,
  oldText: string,
  newText: string,
  blocks: readonly { id: string; markdown: string }[],
): EditProposal | null {
  const anchor = picture.anchor;
  if (
    !anchor ||
    (picture.action !== "insert_after" && picture.action !== "insert_before")
  )
    return null;
  const at = textParagraphs(oldText).findIndex((p) => p.text.includes(anchor));
  if (at < 0) return null;
  const paragraphs = textParagraphs(newText)
    .map((p) => p.text.trim())
    .filter((p) => p && !isPicture(p));
  if (paragraphs.length === 0) return null;
  const paragraph = paragraphs[Math.min(at, paragraphs.length - 1)];
  const block =
    blocks.find((b) => b.markdown.trim() === paragraph) ??
    blocks.find((b) => b.markdown.includes(paragraph));
  if (!block) return null;
  return {
    ...picture,
    block: block.id,
    lastBlock: undefined,
    anchor: block.markdown,
  };
}
