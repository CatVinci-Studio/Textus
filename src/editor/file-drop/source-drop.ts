import type { EditorView } from "@codemirror/view";

/*
 * Files dropped on a document's source: no room opens between blocks, as
 * there are none; the caret follows the pointer to the line's end, and
 * what the files become goes in there as lines of their own.
 */

/** Where files let go at (x, y) go: after the line there, or before the
 *  first line when let go above its middle. */
function placeAt(view: EditorView, x: number, y: number): number {
  const line = view.state.doc.lineAt(view.posAtCoords({ x, y }, false));
  const box = line.number === 1 ? view.coordsAtPos(line.from) : null;
  return box && y < (box.top + box.bottom) / 2 ? line.from : line.to;
}

/** The caret where files let go at (x, y) would go. */
export function showSourcePlace(view: EditorView, x: number, y: number): void {
  const at = placeAt(view, x, y);
  if (view.state.selection.main.head !== at || !view.state.selection.main.empty)
    view.dispatch({ selection: { anchor: at } });
}

/** `markdown` at `at` of `text`, a blank line from what is before and
 *  after it: what to insert, and where the caret goes in it. */
export function asOwnLines(
  text: string,
  at: number,
  markdown: string,
): { insert: string; caret: number } {
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead =
    before === "" || before.endsWith("\n\n")
      ? ""
      : before.endsWith("\n")
        ? "\n"
        : "\n\n";
  const tail =
    after === "" || after.startsWith("\n\n")
      ? ""
      : after.startsWith("\n")
        ? "\n"
        : "\n\n";
  return {
    insert: lead + markdown + tail,
    caret: at + lead.length + markdown.length,
  };
}

/** What the dropped files became, put in at the caret in one undo step. */
export function fillSource(view: EditorView, markdown: string[]): void {
  if (markdown.length === 0 || !view.dom.isConnected) return;
  const at = view.state.selection.main.head;
  const { insert, caret } = asOwnLines(
    view.state.doc.toString(),
    at,
    markdown.join("\n\n"),
  );
  view.dispatch({
    changes: { from: at, insert },
    selection: { anchor: caret },
    scrollIntoView: true,
    userEvent: "input.drop",
  });
  view.focus();
}
