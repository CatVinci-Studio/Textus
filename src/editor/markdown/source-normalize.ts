import { isHistoryTransaction } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { afterComposition } from "../../platform/utils/ime";
import { changedRanges } from "../changed-ranges";
import { cursorTouches } from "../marks/enclosure-runs";
import { nodesBetween } from "../top-level-blocks";

/**
 * What the nodes that hold their source (a link, inline code) share: the
 * ones an edit typed into are followed until each is whole again with the
 * caret away, and put right after every edit meanwhile. Only typing counts;
 * undo and redo restore them as they were.
 */
export interface SourceNormalize {
  name: string;
  /** The nodes kept. */
  match: (node: ProseNode) => boolean;
  /** Whether a node's text is one whole source of its kind. */
  whole: (text: string) => boolean;
  /** The inline nodes one may be inside, looked into for it. */
  inside?: (node: ProseNode) => boolean;
  /** The nodes at `positions` put right, or null when they are. */
  normalize: (state: EditorState, positions: number[]) => Transaction | null;
  /** Also once an input method's composition is done: what it committed
   *  at an edge is read then. */
  afterIme?: boolean;
}

export function sourceNormalizePlugin(spec: SourceNormalize): Plugin<number[]> {
  const key = new PluginKey<number[]>(spec.name);
  const { match, whole } = spec;
  const inside = spec.inside ?? (() => false);
  const put = (state: EditorState) => {
    const positions = key.getState(state) ?? [];
    if (positions.length === 0) return null;
    return spec.normalize(state, positions)?.setMeta(key, true) ?? null;
  };
  /** The nodes an edit typed into, carried through `tr`; one that was
   *  whole with the caret away is done. */
  const tracked = (tr: Transaction, prev: number[], oldState: EditorState) => {
    if (isHistoryTransaction(tr)) return [];
    const found = new Set<number>();
    for (const pos of prev) {
      const before = oldState.doc.nodeAt(pos);
      const done =
        !!before &&
        match(before) &&
        whole(before.textContent) &&
        !cursorTouches(oldState.selection, pos, pos + before.nodeSize);
      const mapped = tr.mapping.map(pos, 1);
      const now = tr.doc.nodeAt(mapped);
      if (!done && now && match(now)) found.add(mapped);
    }
    if (tr.docChanged && !tr.getMeta(key))
      for (const [from, to] of changedRanges(tr))
        nodesBetween(tr.doc, from, to, (node, pos) => {
          if (match(node)) found.add(pos);
          return node.isBlock || inside(node);
        });
    return [...found];
  };
  return new Plugin<number[]>({
    key,
    state: {
      init: () => [],
      apply: (tr, prev, oldState) => tracked(tr, prev, oldState),
    },
    appendTransaction(transactions, _old, state) {
      if (
        transactions.some(
          (tr) => isHistoryTransaction(tr) || tr.getMeta("composition"),
        )
      )
        return null;
      return put(state);
    },
    props: spec.afterIme
      ? {
          handleDOMEvents: {
            compositionend(view) {
              afterComposition(() => {
                const tr = view.isDestroyed ? null : put(view.state);
                if (tr) view.dispatch(tr);
              }, "repair");
              return false;
            },
          },
        }
      : {},
  });
}
