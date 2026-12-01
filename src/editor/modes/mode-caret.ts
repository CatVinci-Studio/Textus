import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/**
 * Keeping your place across a source/WYSIWYG switch. The views share no
 * coordinates, so the bridge is an offset into the markdown plus how far
 * down the pane the caret sat. It is approximate where markdown syntax and
 * document structure disagree, by a few characters at most.
 */
export interface ModeSwitchCaret {
  /** Offset into the tab's markdown. */
  offset: number;
  /** The caret's distance from the top of the visible pane, in screen px;
   *  null when it was off screen. */
  viewportY: number | null;
}

let pending: ModeSwitchCaret | null = null;
let reporter: ((markdown: string) => ModeSwitchCaret | null) | null = null;

/** Handed across exactly one switch: whoever mounts next takes it. */
export function setPendingCaret(caret: ModeSwitchCaret | null): void {
  pending = caret;
}

/** Whether a switch has left a caret for the editor mounting next: its
 *  place, not the reading one kept, is where the page goes. */
export function hasPendingCaret(): boolean {
  return pending !== null;
}

export function takePendingCaret(): ModeSwitchCaret | null {
  const caret = pending;
  pending = null;
  return caret;
}

/** The on-screen WYSIWYG editor registers how to read its caret. Returns the
 *  unregister function. */
export function registerCaretReporter(
  report: (markdown: string) => ModeSwitchCaret | null,
): () => void {
  reporter = report;
  return () => {
    if (reporter === report) reporter = null;
  };
}

/** `markdown` is the tab's text as the source view shows it: the file's own
 *  spelling, which re-serializing wouldn't reproduce. */
export function captureEditorCaret(markdown: string): ModeSwitchCaret | null {
  return reporter?.(markdown) ?? null;
}

/** The source editor's caret as a markdown offset. CodeMirror measures its
 *  own lines, so the mirror element a textarea needed is gone. */
export function readSourceCaret(view: EditorView): ModeSwitchCaret {
  const offset = view.state.selection.main.head;
  const scroller = view.scrollDOM;
  const box = scroller.getBoundingClientRect();
  let viewportY: number | null = null;
  try {
    const coords = view.coordsAtPos(offset);
    if (coords && coords.top >= box.top && coords.top <= box.bottom)
      viewportY = coords.top - box.top;
  } catch {
    // No layout for that position (hidden): don't restore scroll.
  }
  return { offset, viewportY };
}

/** CodeMirror's own scroll to `pos`, `y` px below the pane's top: resolved
 *  in its measure, with its heights, not ours (the class is the view's, so
 *  this module doesn't load CodeMirror). */
function scrollSourceTo(view: EditorView, pos: number, y: number) {
  const { scrollIntoView } = view.constructor as typeof EditorView;
  view.dispatch({ effects: scrollIntoView(pos, { y: "start", yMargin: y }) });
}

/** Places the source caret at a markdown offset and scrolls it to where the
 *  WYSIWYG caret was. */
export function applySourceCaret(
  view: EditorView,
  caret: ModeSwitchCaret,
): void {
  const offset = Math.max(0, Math.min(caret.offset, view.state.doc.length));
  view.dispatch({ selection: { anchor: offset } });
  view.focus();
  // Only a caret CodeMirror has drawn (near what shows): one far off stays
  // where the view put its scroll back.
  if (!view.coordsAtPos(offset)) return;
  const height = view.scrollDOM.clientHeight;
  scrollSourceTo(view, offset, caret.viewportY ?? height / 3);
}

/** Typewriter mode: each edit or caret move centres the caret's line in
 *  the source pane as part of the same update. */
export function typewriterSource(on: () => boolean): Extension {
  return EditorState.transactionExtender.of((tr) =>
    on() && (tr.docChanged || tr.selection)
      ? {
          effects: EditorView.scrollIntoView(tr.newSelection.main.head, {
            y: "center",
          }),
        }
      : null,
  );
}
