import type { EditorView } from "@codemirror/view";
import { nextFootnoteLabel } from "../insert-footnote";

/** A footnote reference or definition's label as written: `[^3]`. */
const LABEL = /\[\^([^\]\s^]+)\]/g;

/**
 * Format › Footnote in source mode, as the rendered editor does it: `[^n]`
 * after the selection, `[^n]: ` on its own block at the end, the caret
 * there to write the note.
 */
export function insertSourceFootnote(view: EditorView): boolean {
  const { state } = view;
  const text = state.doc.toString();
  const label = nextFootnoteLabel([...text.matchAll(LABEL)].map((m) => m[1]));
  const at = state.selection.main.to;
  // A blank line before the definition; the reference may be what ends
  // the text.
  const ending = at === text.length ? "" : /\n{0,2}$/.exec(text)![0];
  const definition = `${"\n\n".slice(ending.length)}[^${label}]: `;
  const changes = state.changes([
    { from: at, insert: `[^${label}]` },
    { from: text.length, insert: definition },
  ]);
  view.dispatch({
    changes,
    selection: { anchor: changes.newLength },
    scrollIntoView: true,
  });
  return true;
}
