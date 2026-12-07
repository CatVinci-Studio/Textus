import { wordsOfNode } from "../../editor/text-positions";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorState } from "@milkdown/kit/prose/state";
import { headingTrail } from "../../editor/markdown/doc-markdown";
import {
  charUnits,
  type DocumentFacts,
} from "../../panels/ai/chat/quick-ask/button-scope";

// Kept per document version: the panel reads it at each of its renders.
const sizes = new WeakMap<ProseNode, { units: number; headings: boolean }>();

/** The document's size, whether it has headings, and the caret's section,
 *  for the AI's one-click buttons. */
export function documentFacts(state: EditorState): DocumentFacts {
  const { doc, selection } = state;
  let size = sizes.get(doc);
  if (!size) {
    let headings = false;
    doc.forEach((node) => {
      if (node.type.name === "heading") headings = true;
    });
    size = { units: charUnits(wordsOfNode(doc)), headings };
    sizes.set(doc, size);
  }
  const path = headingTrail(doc, selection.from).path;
  return { ...size, section: path.at(-1)?.text ?? null };
}
