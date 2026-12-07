import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { PluginKey, Transaction } from "@milkdown/kit/prose/state";
import type {
  Decoration,
  DecorationSet,
  EditorView,
} from "@milkdown/kit/prose/view";
import { afterComposition } from "../platform/utils/ime";
import {
  changedRanges,
  decorateAll,
  redecorateChanged,
  redrawBlocks,
  touchedBlocks,
} from "./changed-ranges";

/**
 * Per-block decorations kept in step with each edit for the cost of the
 * blocks it touched, and held still under an open input method
 * composition: one drawn mid-composition splits the text node the IME
 * writes into, which aborts or doubles the preedit on WebKitGTK, and the
 * preedit's Latin letters are not yet the text. What a composition
 * changed is drawn once it has ended (settledFlush).
 */
export interface Settled {
  set: DecorationSet;
  /** What a composition changed, drawn once it ends. */
  pending: [number, number][];
}

export interface BlockDecorator {
  match: (node: ProseNode) => boolean;
  decorate: (node: ProseNode, pos: number) => Decoration[];
}

export function settledInit(doc: ProseNode, by: BlockDecorator): Settled {
  return { set: decorateAll(doc, by.match, by.decorate), pending: [] };
}

/** `prev` after `tr`: itself when nothing it draws can have changed. */
export function settledApply<S extends Settled>(
  prev: S,
  tr: Transaction,
  by: BlockDecorator,
): S {
  const pending = prev.pending.map(([from, to]): [number, number] => [
    tr.mapping.map(from, -1),
    tr.mapping.map(to, 1),
  ]);
  if (tr.getMeta("composition"))
    return tr.docChanged
      ? {
          ...prev,
          set: prev.set.map(tr.mapping, tr.doc),
          pending: [...pending, ...changedRanges(tr)],
        }
      : prev;
  if (!tr.docChanged && !pending.length) return prev;
  let set = redecorateChanged(prev.set, tr, by.match, by.decorate);
  if (pending.length)
    set = redrawBlocks(
      set,
      tr.doc,
      touchedBlocks(tr.doc, pending, by.match),
      by.match,
      by.decorate,
    );
  return { ...prev, set, pending: [] };
}

/** A compositionend handler that has what the composition changed drawn
 *  once its commit is in. */
export function settledFlush<S extends Settled>(key: PluginKey<S>) {
  return (view: EditorView): boolean => {
    afterComposition(() => {
      if (view.isDestroyed) return;
      if (key.getState(view.state)?.pending.length)
        view.dispatch(view.state.tr.setMeta(key, "flush"));
    });
    return false;
  };
}
