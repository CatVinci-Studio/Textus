import {
  Plugin,
  Selection,
  type Command,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import {
  isInTable,
  selectedRect,
  addRowAfter,
  goToNextCell,
} from "@milkdown/kit/prose/tables";
import { stateWithLiveSelection } from "../live-selection";
import { isImeKey } from "../../platform/utils/ime";

/** A code block indents with a tab, as source mode does (and it shows four
 *  columns wide in both); the front matter's YAML forbids tabs, and a
 *  formula keeps the two spaces it always had. */
const indentFor = (state: EditorState) =>
  state.selection.$from.parent.type.name === "code_block" ? "\t" : "  ";

/**
 * Tab and Shift+Tab in a code block (or a formula, or the front matter): an
 * indent at the caret, or each selected
 * line indented or outdented (a tab in code, two spaces elsewhere). Null when there is
 * nothing to do, or the selection leaves the block.
 */
export function indentCodeLines(
  state: EditorState,
  direction: 1 | -1,
): Transaction | null {
  const { $from, $to, empty } = state.selection;
  if (!$from.sameParent($to)) return null;
  const indent = indentFor(state);
  if (direction === 1 && empty) return state.tr.insertText(indent);
  const start = $from.start();
  const text = $from.parent.textContent;
  const lineStarts: number[] = [];
  let at = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
  for (;;) {
    lineStarts.push(at);
    const next = text.indexOf("\n", at);
    // A selection ending at a line's start leaves that line alone.
    if (next < 0 || next + 1 >= $to.parentOffset) break;
    at = next + 1;
  }
  const tr = state.tr;
  // Last line first, so the earlier offsets still hold.
  for (const line of lineStarts.reverse()) {
    if (direction === 1) {
      tr.insertText(indent, start + line);
      continue;
    }
    const lead = /^(\t| {1,2})/.exec(text.slice(line))?.[0].length ?? 0;
    if (lead) tr.delete(start + line, start + line + lead);
  }
  return tr.docChanged ? tr : null;
}

/**
 * Tab / Shift+Tab in a table: the next / previous cell, the caret at the end
 * of its text. prosemirror-tables' own command selects the whole cell.
 */
const moveToCell =
  (direction: 1 | -1): Command =>
  (state, dispatch) => {
    let moved: Transaction | undefined;
    if (!goToNextCell(direction)(state, (tr) => (moved = tr))) return false;
    if (dispatch && moved) {
      const $end = moved.doc.resolve(moved.selection.to);
      dispatch(moved.setSelection(Selection.near($end, -1)).scrollIntoView());
    }
    return true;
  };

/**
 * Tab at a table's last cell adds a row and jumps into it; elsewhere in a
 * table Tab moves between cells, and in a block of code it indents. Runs
 * ahead of gfm's table keymap; a list's Tab (a level in or out) is the
 * preset's own. Anywhere else (a quote, a callout, a paragraph) it does
 * nothing.
 */
export const tabExtendPlugin = $prose(
  () =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (event.key !== "Tab" || isImeKey(event, view)) return false;
          // Ctrl+Tab goes to the next document tab.
          if (event.ctrlKey || event.metaKey || event.altKey) return false;

          const state = stateWithLiveSelection(view);
          const { $from } = state.selection;

          // A block of code: a code block, a display formula, the front
          // matter's YAML.
          if ($from.parent.type.spec.code && $from.parent.isTextblock) {
            const tr = indentCodeLines(state, event.shiftKey ? -1 : 1);
            if (tr) view.dispatch(tr.scrollIntoView());
            // Never on to the browser, which moves the focus out.
            return true;
          }
          if (event.shiftKey)
            return isInTable(state) && moveToCell(-1)(state, view.dispatch);

          if (isInTable(state)) {
            const rect = selectedRect(state);
            const atLastCell =
              rect.bottom === rect.map.height && rect.right === rect.map.width;
            if (!atLastCell) return moveToCell(1)(state, view.dispatch);

            addRowAfter(state, view.dispatch);
            moveToCell(1)(view.state, view.dispatch);
            return true;
          }

          return false;
        },
      },
    }),
);

/**
 * Tab and Shift+Tab never take the focus out of the text (F6 does). A
 * listener of its own, added after ProseMirror's, so every key handler has
 * had its turn and marked the event if it used it.
 */
export const tabStaysPlugin = $prose(
  () =>
    new Plugin({
      view(view) {
        const keepFocus = (event: KeyboardEvent) => {
          if (event.key !== "Tab" || event.defaultPrevented) return;
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (isImeKey(event)) return;
          event.preventDefault();
        };
        view.dom.addEventListener("keydown", keepFocus);
        return {
          destroy: () => view.dom.removeEventListener("keydown", keepFocus),
        };
      },
    }),
);
