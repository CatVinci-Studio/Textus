import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { isImeKey } from "../platform/utils/ime";
import { stateWithLiveSelection } from "./live-selection";
import { arrowPastSourceEdge } from "./markdown/link-reveal";
import {
  applyReveal,
  revealAll,
  type Reveal,
  type RevealState,
} from "./reveal-state";

const ARROWS: Record<string, 1 | -1> = { ArrowLeft: -1, ArrowRight: 1 };

/**
 * The plugin of an inline node that holds its source (inline code, bold):
 * its syntax hidden or shown as `reveal` draws it, and Left and Right
 * passing an edge of it in one step, since just outside and just inside are
 * one place on screen. `ends`: how many characters open and close a node,
 * stepped over as one.
 */
export function sourceRevealPlugin(
  name: string,
  reveal: Reveal,
  ends?: (node: ProseNode) => [number, number],
): Plugin<RevealState> {
  const key = new PluginKey<RevealState>(name);
  return new Plugin<RevealState>({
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
          reveal.match,
          ends,
        );
        if (to === null) return false;
        event.preventDefault();
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, to)),
        );
        return true;
      },
    },
  });
}
