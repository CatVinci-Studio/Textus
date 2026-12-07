import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { isImeKey } from "../../platform/utils/ime";
import { stateWithLiveSelection } from "../live-selection";
import { arrowPastSourceEdge } from "../markdown/link-reveal";
import {
  applyReveal,
  revealAll,
  type Reveal,
  type RevealState,
} from "../reveal-state";
import { codeEnds, isCodeSpan } from "./code-source";

const key = new PluginKey<RevealState>("code-reveal");

const reveal: Reveal = {
  match: isCodeSpan,
  decorate(node, pos, touches) {
    const { open, close } = codeEnds(node.textContent);
    const start = pos + 1;
    const end = pos + node.nodeSize - 1;
    const shown = touches(pos, pos + node.nodeSize);
    const spec = {
      class: shown ? "link-source-syntax" : "link-source-hidden",
      spellcheck: "false",
    };
    const parts: [number, number][] = [
      [start, start + open],
      [end - close, end],
    ];
    return parts
      .filter(([from, to]) => to > from)
      .map(([from, to]) => Decoration.inline(from, to, spec));
  },
};

const ARROWS: Record<string, 1 | -1> = { ArrowLeft: -1, ArrowRight: 1 };

/** Inline code reads as its code; its backticks show while the caret is on
 *  it. Left and Right pass an edge of it in one step: just outside and just
 *  inside are one place on screen. */
export const codeRevealPlugin = $prose(
  () =>
    new Plugin<RevealState>({
      key,
      state: {
        init: (_config, state) => revealAll(state, reveal),
        apply: (tr, prev, oldState, newState) =>
          applyReveal(tr, prev, oldState, newState, reveal),
      },
      props: {
        decorations: (state) => key.getState(state)?.set,
        handleKeyDown(view, event) {
          const dir = ARROWS[event.key];
          if (!dir || isImeKey(event, view)) return false;
          if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
            return false;
          const to = arrowPastSourceEdge(
            stateWithLiveSelection(view),
            dir,
            isCodeSpan,
          );
          if (to === null) return false;
          event.preventDefault();
          view.dispatch(
            view.state.tr.setSelection(
              TextSelection.create(view.state.doc, to),
            ),
          );
          return true;
        },
      },
    }),
);
