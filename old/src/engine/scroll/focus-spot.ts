/**
 * Where the focus is drawn in a scroller, in its content's own coordinates
 * (so the same whatever it is scrolled to): an editor's caret, else the
 * focused element. What tells a guard (scroll-owner.ts) the engine's
 * reveal of the focus from any other scroll: a reveal brings it into
 * sight.
 */
interface Spot {
  top: number;
  bottom: number;
}

/** The focus's box on screen, if it is in `scroller`. */
function focusBox(scroller: Element): DOMRect | null {
  const at = document.activeElement;
  if (!at || at === document.body || !scroller.contains(at)) return null;
  const selection = window.getSelection();
  const node = selection?.focusNode;
  if (at instanceof HTMLElement && at.isContentEditable && node) {
    if (!at.contains(node)) return null;
    const range = document.createRange?.();
    if (range && selection.rangeCount) {
      range.setStart(node, selection.focusOffset);
      const rect = range.getClientRects?.()[0];
      if (rect && rect.height) return rect;
    }
    const el = node instanceof Element ? node : node.parentElement;
    return el?.getBoundingClientRect() ?? null;
  }
  return at.getBoundingClientRect();
}

/** The focus in `scroller`, or null where it is elsewhere. */
function focusSpot(scroller: HTMLElement): Spot | null {
  const box = focusBox(scroller);
  if (!box) return null;
  const top = box.top - scroller.getBoundingClientRect().top;
  return {
    top: top + scroller.scrollTop,
    bottom: top + box.height + scroller.scrollTop,
  };
}

/** Whether `spot` shows with the scroller at `top`. */
function inSight(spot: Spot, top: number, scroller: HTMLElement): boolean {
  return spot.bottom > top && spot.top < top + scroller.clientHeight;
}

/** Whether `scroller`, scrolled from `from` to where it is, is the engine
 *  revealing the focus: the focus is in it, and brought into sight. Any
 *  other scroll - with the focus elsewhere (a phone with no keyboard up
 *  never gave the editor the keys), one that leaves the focus out of
 *  sight, or one that moves a page whose focus showed already - is
 *  someone's own (an assistive tool's, a test's driver), not the
 *  engine's. */
export function revealsFocus(scroller: HTMLElement, from: number): boolean {
  const spot = focusSpot(scroller);
  if (!spot) return false;
  return (
    !inSight(spot, from, scroller) &&
    inSight(spot, scroller.scrollTop, scroller)
  );
}
