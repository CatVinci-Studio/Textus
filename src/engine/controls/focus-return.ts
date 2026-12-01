/**
 * Moving the focus without scrolling, and giving it back: the one way the
 * window's surfaces (dialogs, menus, a tab brought to the front) do it, so
 * the scroll owner (rebuild section 2) can take every such move through
 * one place.
 */

/** Focuses `el`, scrolling nothing. `visible`: whether it shows the
 *  keyboard's ring, said outright - WebKit and Chromium guess differently
 *  for a focus moved by script. */
export function focusQuietly(el: HTMLElement, visible?: boolean): void {
  el.focus({
    preventScroll: true,
    ...(visible === undefined ? {} : { focusVisible: visible }),
  } as FocusOptions);
}

/** Where the focus was, to come back to: the element and, in editable
 *  text, its caret - focus() alone puts a contenteditable's at its start. */
export interface FocusSpot {
  readonly el: HTMLElement;
  readonly caret: Range | null;
}

/** The focus now, or null when nothing has it. */
export function noteFocus(): FocusSpot | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  const selection = window.getSelection();
  const caret =
    el.isContentEditable && selection && selection.rangeCount > 0
      ? selection.getRangeAt(0).cloneRange()
      : null;
  return { el, caret };
}

/** Whether the focus is nowhere: on the page's body, or on something gone. */
export function focusLost(): boolean {
  const at = document.activeElement;
  return !at || at === document.body || !at.isConnected;
}

/** Puts the focus back at `spot`, its caret with it; false when it is
 *  gone from the page. */
export function giveFocusBack(spot: FocusSpot | null): boolean {
  if (!spot?.el.isConnected) return false;
  focusQuietly(spot.el);
  const { caret } = spot;
  if (caret && spot.el.contains(caret.startContainer)) {
    const now = window.getSelection();
    now?.removeAllRanges();
    now?.addRange(caret);
  }
  return true;
}
