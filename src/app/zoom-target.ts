import { tabElement } from "../engine/layout/tab-element";
import { islandAt } from "../engine/frame/frame-store";
import { tabInUse, windowLayout } from "../engine/layout/store";
import { paneById } from "../engine/layout/tree";
import { zoomPanesOf, type ZoomPane } from "../engine/zoom/zoom-panes";

/// What a zoom is for: the tab and the pane under the pointer, and the
/// caret a phone's WebKit leaves behind (useZoom.ts).

/// The tab a zoom is for: the one under the pointer, else the one in use;
/// null when it shows no document.
export function zoomTab(
  x: number | null,
  y: number | null,
): HTMLElement | null {
  const island = x !== null && y !== null ? islandAt(x, y) : null;
  const front = island && paneById(windowLayout().root, island.paneId)?.front;
  const id = (front && tabElement(front) && front) || tabInUse();
  return zoomPanesOf(id).length ? tabElement(id) : null;
}

/// In `tab`: the pane under the pointer, else the focused one, else the
/// first on screen, a rendered one first. Split view's panes sit side by
/// side, hence the x.
export function zoomPane(
  tab: HTMLElement,
  x: number | null,
  y: number | null,
): ZoomPane | null {
  const panes = zoomPanesOf(tab.dataset.tabId!).sort(
    (a, b) => Number(a.kind === "source") - Number(b.kind === "source"),
  );
  const shown = panes.filter((pane) => {
    if (pane.kind === "rendered" && !pane.content()) return false;
    const box = pane.scroller.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  });
  const under = (pane: ZoomPane) => {
    const box = pane.scroller.getBoundingClientRect();
    return (
      (x === null || (x >= box.left && x <= box.right)) &&
      y !== null &&
      y >= box.top &&
      y <= box.bottom
    );
  };
  return (
    shown.find(under) ??
    shown.find((pane) => pane.scroller.contains(document.activeElement)) ??
    shown[0] ??
    null
  );
}

/** A phone's WebKit places its own caret only as the selection changes:
 *  the text zoomed and scrolled under it, the caret stayed where the text
 *  was. The same selection set again has it placed anew. */
export function caretAgain(tab: HTMLElement) {
  const selection = document.getSelection();
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection ?? {};
  if (!selection || !anchorNode || !focusNode || !tab.contains(focusNode))
    return;
  // Typing in a field (find, a table cell's input): its caret is its own.
  const active = document.activeElement;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    (active instanceof HTMLElement &&
      active.isContentEditable &&
      !active.contains(focusNode))
  )
    return;
  selection.removeAllRanges();
  selection.setBaseAndExtent(
    anchorNode,
    anchorOffset!,
    focusNode,
    focusOffset!,
  );
}
