import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { isImeKey } from "../../platform/utils/ime";
import { cursorTouches } from "../cursor-touches";
import { setCaret, stateWithLiveSelection } from "../live-selection";
import { revealMoved, revealSelection } from "../pointer-hold";

const key = new PluginKey<DecorationSet>("math-block-source");

const MATH_BLOCK = "math_block";

/** The formula blocks the caret touches, marked as showing their source:
 *  a panel with a line box for the caret, even when empty. */
function shown(state: EditorState): DecorationSet {
  const { doc } = state;
  const selection = revealSelection(state);
  const decorations: Decoration[] = [];
  doc.nodesBetween(
    Math.max(0, selection.from - 1),
    Math.min(doc.content.size, selection.to + 1),
    (node, pos) => {
      if (node.type.name !== MATH_BLOCK) return;
      const to = pos + node.nodeSize;
      if (cursorTouches(selection, pos, to))
        decorations.push(
          Decoration.node(pos, to, { class: "math-block-revealed" }),
        );
    },
  );
  return DecorationSet.create(doc, decorations);
}

/** The formula block the caret is in, and where it starts. */
function blockAt(state: EditorState) {
  const { $from, $to } = state.selection;
  if ($from.parent.type.name !== MATH_BLOCK || !$from.sameParent($to))
    return null;
  return { node: $from.parent, start: $from.before() };
}

/**
 * A formula block's source while the caret is on it: shown in its panel;
 * Left at its start and Right at its end step out of it; Backspace or
 * Delete in an empty one removes it, and over all it holds empties it.
 */
export const mathBlockSourcePlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key,
      state: {
        init: (_config, state) => shown(state),
        apply: (tr, prev, oldState, newState) =>
          !tr.docChanged && !revealMoved(oldState, newState)
            ? prev
            : shown(newState),
      },
      props: {
        decorations: (state) => key.getState(state),
        handleKeyDown(view, event) {
          if (isImeKey(event, view)) return false;
          if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey)
            return false;
          const state = stateWithLiveSelection(view);
          const deletes = event.key === "Backspace" || event.key === "Delete";
          // The block selected whole, as a double click often gives.
          const { from, to } = state.selection;
          const picked = deletes && to > from ? state.doc.nodeAt(from) : null;
          if (
            picked?.type.name === MATH_BLOCK &&
            picked.content.size > 0 &&
            to === from + picked.nodeSize
          ) {
            event.preventDefault();
            const tr = view.state.tr.delete(from + 1, to - 1);
            view.dispatch(
              tr.setSelection(TextSelection.create(tr.doc, from + 1)),
            );
            return true;
          }
          const block = blockAt(state);
          if (!block) return false;
          const { node, start } = block;
          const { selection } = state;
          const offset = selection.$from.parentOffset;
          const size = node.content.size;
          const arrow =
            event.key === "ArrowRight" && offset === size
              ? start + node.nodeSize
              : event.key === "ArrowLeft" && offset === 0
                ? start
                : null;
          if (arrow !== null && selection.empty && size > 0) {
            event.preventDefault();
            setCaret(view, arrow);
            return true;
          }
          if (!deletes) return false;
          if (selection.empty && size === 0) {
            event.preventDefault();
            const tr = view.state.tr.delete(start, start + node.nodeSize);
            view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start)));
            return true;
          }
          const all =
            selection.from === start + 1 && selection.to === start + 1 + size;
          if (selection.empty || !all) return false;
          event.preventDefault();
          const tr = view.state.tr.delete(start + 1, start + 1 + size);
          view.dispatch(
            tr.setSelection(TextSelection.create(tr.doc, start + 1)),
          );
          return true;
        },
      },
    }),
);
