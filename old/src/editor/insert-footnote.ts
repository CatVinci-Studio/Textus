import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";

/**
 * Format › Footnote: a numbered reference (`[^3]`) where the caret is, and
 * its definition (`[^3]: `) at the end of the document, where Markdown's
 * footnote definitions go, with the caret in it to write the note.
 */

/** One more than the highest numbered label in use, so a new footnote
 *  never takes over another's note. */
export function nextFootnoteLabel(labels: Iterable<string>): string {
  let highest = 0;
  for (const label of labels)
    if (/^\d+$/.test(label)) highest = Math.max(highest, Number(label));
  return String(highest + 1);
}

function footnoteLabels(doc: ProseNode): string[] {
  const labels: string[] = [];
  doc.descendants((node) => {
    if (/^footnote_(reference|definition)$/.test(node.type.name))
      labels.push(String(node.attrs.label));
  });
  return labels;
}

/** The reference after the selection, the definition at the end, the caret
 *  in the definition. False where text can't hold a reference (code). */
export function insertFootnote(view: EditorView): boolean {
  const { state } = view;
  const {
    footnote_reference: reference,
    footnote_definition: definition,
    paragraph,
  } = state.schema.nodes;
  if (!reference || !definition || !paragraph) return false;
  const { $to } = state.selection;
  const at = $to.index();
  if (
    $to.parent.type.spec.code ||
    !$to.parent.canReplaceWith(at, at, reference)
  )
    return false;
  const label = nextFootnoteLabel(footnoteLabels(state.doc));
  const tr = state.tr.insert($to.pos, reference.create({ label }));
  const end = tr.doc.content.size;
  tr.insert(end, definition.create({ label }, paragraph.create()));
  // Inside the definition and its paragraph.
  tr.setSelection(TextSelection.create(tr.doc, end + 2));
  view.dispatch(tr.scrollIntoView());
  return true;
}
