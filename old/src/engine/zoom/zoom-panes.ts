import type { EditorView } from "@codemirror/view";

/**
 * Where a tab's document scrolls, told by each editor as it mounts: what a
 * zoom step holds still under the pointer. A tab in split view has two.
 */
export type ZoomPane =
  | {
      kind: "rendered";
      scroller: HTMLElement;
      /** The zoomed column, once the editor has drawn it. */
      content: () => Element | null;
    }
  | { kind: "source"; scroller: HTMLElement; view: EditorView }
  /** A plugin's page that asked to zoom: told the zoom, it draws by it. */
  | { kind: "page"; scroller: HTMLElement };

const panes = new Map<string, Set<ZoomPane>>();

/** Adds `pane` to `tabId`'s; returns the take-back. */
export function registerZoomPane(tabId: string, pane: ZoomPane): () => void {
  let own = panes.get(tabId);
  if (!own) panes.set(tabId, (own = new Set()));
  own.add(pane);
  return () => {
    own.delete(pane);
    if (!own.size && panes.get(tabId) === own) panes.delete(tabId);
  };
}

/** `tabId`'s panes, in the order they mounted; none when it shows no
 *  document. */
export function zoomPanesOf(tabId: string): ZoomPane[] {
  return [...(panes.get(tabId) ?? [])];
}

/** Every tab's panes. */
export function allZoomPanes(): ZoomPane[] {
  return [...panes.values()].flatMap((own) => [...own]);
}

/** The pane the last zoom held still (the one under the pointer), by tab:
 *  what a split view's other pane follows once the zoom is laid out. */
const heldByZoom = new Map<string, ZoomPane>();

export function zoomHeld(tabId: string, pane: ZoomPane): void {
  heldByZoom.set(tabId, pane);
}

/** The pane of `tabId` its last zoom held, if it is still one of its. */
export function heldInZoom(tabId: string): ZoomPane | null {
  const pane = heldByZoom.get(tabId);
  return pane && panes.get(tabId)?.has(pane) ? pane : null;
}
