import type { EditorView } from "@codemirror/view";
import type { ImageStore } from "../images/image-store";
import { createSubscribers } from "../../platform/utils/store";

/**
 * The source editor in a subtree. CodeMirror itself loads with source mode,
 * so this module holds only a map: app code that places the caret needn't
 * import the editor at startup. `SourceEditor` registers on mount.
 */
const views = new WeakMap<HTMLElement, SourceView>();
const built = createSubscribers<[SourceView]>();

/** What the Edit menu asks of the editor that has the keyboard. */
export type SourceEdit = "undo" | "redo" | "select-all";

interface SourceView {
  host: HTMLElement;
  view: EditorView;
  /** Its own Undo, Redo and Select All: the system's do nothing in a
   *  CodeMirror document off macOS. */
  edit: (action: SourceEdit) => void;
}

export function registerSourceView(
  host: HTMLElement,
  view: EditorView,
  edit: (action: SourceEdit) => void,
): void {
  const source = { host, view, edit };
  views.set(host, source);
  built.publish(source);
}

export function unregisterSourceView(host: HTMLElement): void {
  views.delete(host);
}

/**
 * `ready` with the source editor in `root()` - at once if it is built, and
 * again for each one built there after (CodeMirror loads with source
 * mode's first use; a view torn down and built again, as React may on
 * mount, is a new one) - until the returned stop is called.
 */
export function eachSourceBuilt(
  root: () => ParentNode | null,
  ready: (view: SourceView) => void,
): () => void {
  const stop = built.subscribe((source) => {
    if (root()?.contains(source.host)) ready(source);
  });
  const now = root();
  const there = now ? sourceViewAt(now) : null;
  if (there) ready(there);
  return stop;
}

/** The active tab's source editor, if source mode or split view is showing. */
export function sourceViewAt(root: ParentNode = document): SourceView | null {
  const host = root.querySelector<HTMLElement>(".source-view");
  return (host && views.get(host)) ?? null;
}

/** How each document's source editor stores a picture dropped on it, by
 *  tab; a tab without one (read-only, the playground) takes no drops. */
const stores = new Map<string, ImageStore>();

export function setSourceImageStore(tabId: string, store: ImageStore) {
  stores.set(tabId, store);
  return () => {
    if (stores.get(tabId) === store) stores.delete(tabId);
  };
}

/** The source editor of tab `tabId` that takes files, and its store. */
export function sourceTaking(
  tabId: string,
): { view: EditorView; store: ImageStore } | null {
  const store = stores.get(tabId);
  const tab =
    store && document.querySelector(`[data-tab-id="${CSS.escape(tabId)}"]`);
  const view = tab && sourceViewAt(tab)?.view;
  return view && store && !view.state.readOnly ? { view, store } : null;
}
