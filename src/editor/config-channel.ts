import type { EditorState, Transaction } from "@milkdown/kit/prose/state";

/**
 * Settings reach the editor's plugins as one transaction that names the
 * keys that changed: a plugin draws again only for a key it draws by,
 * instead of every plugin comparing what it read on every transaction.
 * Decorations are state, so a change to what they show is a transaction.
 */
export const CONFIG_KEYS = [
  "language",
  "codeLineNumbers",
  "colorSwatches",
  "diagramEngine",
  "enableMath",
  "enableMermaid",
  "singleNewline",
] as const;

export type ConfigKey = (typeof CONFIG_KEYS)[number];

const META = "textus-config";

/** The transaction telling the plugins `keys` changed: no edit, not in
 *  the undo history. */
export function configChange(
  state: EditorState,
  keys: readonly ConfigKey[],
): Transaction {
  return state.tr.setMeta(META, new Set(keys)).setMeta("addToHistory", false);
}

/** Whether `tr` says any of `keys` changed. */
export function configChanged(
  tr: Transaction,
  ...keys: readonly ConfigKey[]
): boolean {
  const changed = tr.getMeta(META) as ReadonlySet<ConfigKey> | undefined;
  return !!changed && keys.some((key) => changed.has(key));
}
