import type { PluginKey, StateField } from "@milkdown/kit/prose/state";
import { Marks } from "./layers/layers";

/**
 * A layer's marks as a plugin's state: a set handed in as `key`'s meta
 * replaces them; otherwise they follow the document's changes.
 */
export function metaDecorations(key: PluginKey<Marks>): StateField<Marks> {
  return {
    init: () => Marks.empty,
    apply: (tr, set) =>
      (tr.getMeta(key) as Marks | undefined) ?? set.map(tr.mapping, tr.doc),
  };
}
