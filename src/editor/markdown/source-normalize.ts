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
  /** Whether a node is one whole source of its kind, with nothing more to
   *  wait for. */
  whole: (node: ProseNode) => boolean;
  /** The inline nodes one may be inside, looked into for it. */
  inside?: (node: ProseNode) => boolean;
  /** The nodes at `positions` put right, or null when they are. `crossed`
   *  (crossedEdge) for the edit just made. */
  normalize: (
    state: EditorState,
    positions: number[],
    crossed: Crossed,
  ) => Transaction | null;
  /** Also once an input method's composition is done: what it committed
   *  at an edge is read then. */
  afterIme?: boolean;
}

/** Whether the edit took out one edge of the node now at `pos` together
 *  with what was outside it. */
export type Crossed = (
  pos: number,
  node: ProseNode,
  side: "start" | "end",
) => boolean;

/**
 * Whether `tr` deleted across an edge of the node now at `pos`: from inside
 * it to outside it (a selection from the middle of a bold to past its end,
 * deleted or typed over). The node is then still one, with that end to be
 * written again; a deletion inside it of its delimiter alone is not this.
 */
function crossedEdge(
  tr: Transaction,
  oldState: EditorState,
  pos: number,
  node: ProseNode,
  side: "start" | "end",
): boolean {
  if (!tr.docChanged) return false;
  const back = tr.mapping.invert();
  // The edge that is still there says where the node was.
  let edge: number;
  if (side === "end") {
    const was = oldState.doc.nodeAt(back.map(pos, 1));
    if (was?.type !== node.type) return false;
    edge = back.map(pos, 1) + was.nodeSize;
  } else {
    const end = back.map(pos + node.nodeSize, -1);
    const was = oldState.doc.resolve(end).nodeBefore;
    if (was?.type !== node.type) return false;
    edge = end - was.nodeSize;
  }
  let crossed = false;
  for (const map of tr.mapping.maps) {
    map.forEach((from, to) => {
      crossed ||=
        side === "end" ? from < edge && to >= edge : from <= edge && to > edge;
    });
    edge = map.map(edge, side === "end" ? -1 : 1);
  }
  return crossed;
}

export function sourceNormalizePlugin(spec: SourceNormalize): Plugin<number[]> {
  const key = new PluginKey<number[]>(spec.name);
  const { match, whole } = spec;
  const inside = spec.inside ?? (() => false);
  const put = (state: EditorState, crossed: Crossed = () => false) => {
    const positions = key.getState(state) ?? [];
    if (positions.length === 0) return null;
    return (
      spec.normalize(state, positions, crossed)?.setMeta(key, true) ?? null
    );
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
        whole(before) &&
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
    appendTransaction(transactions, oldState, state) {
      if (
        transactions.some(
          (tr) => isHistoryTransaction(tr) || tr.getMeta("composition"),
        )
      )
        return null;
      // One edit at a time says what it crossed.
      const [tr] = transactions;
      return put(state, (pos, node, side) =>
        transactions.length === 1
          ? crossedEdge(tr, oldState, pos, node, side)
          : false,
      );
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
