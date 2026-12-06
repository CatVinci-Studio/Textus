/**
 * A view's column held where the reader saw it as the view takes its new
 * width. The clock lays a view out at its end size on a motion's first
 * frame; a column centred in it (a document's text, a settings page) would
 * re-centre there at once - half the sidebar's width away - and only then
 * ride with the island. So the column's place in its view is read once
 * before the change and once after, and the gap between them is carried
 * by the element marked `data-frame-carry` (the view's scroller, so the
 * caret, sticky headers and the margin go with it), easing out on the
 * island's own curve: from where it was to where it ends, never back.
 *
 * Inside a carrier, `data-frame-column` marks the column whose start is
 * held (its content box: where the text begins). Down, the carrier's own
 * top is held: what a mode puts over it (Zen's room for its ×) moves it.
 */

export interface Carried {
  el: HTMLElement;
  /** Px it is held off its end place at the motion's start, across and
   *  down. */
  by: { x: number; y: number };
}

/** Where a carrier shows its contents in its view: its column's start
 *  across, and its own top down (a top of its content would scroll). */
export interface Start {
  x: number;
  y: number;
}

const CARRIER = "[data-frame-carry]";
const COLUMN = "[data-frame-column]";

/** Where each carrier's column starts and the carrier's top lies, in from
 *  `view`'s top left as it is drawn now (a carry under way included). One
 *  layout read. */
export function columnStarts(view: HTMLElement): Map<HTMLElement, Start> {
  const starts = new Map<HTMLElement, Start>();
  const carriers = view.querySelectorAll<HTMLElement>(CARRIER);
  if (!carriers.length) return starts;
  const origin = view.getBoundingClientRect();
  for (const el of carriers) {
    const column = el.querySelector<HTMLElement>(COLUMN);
    if (!column) continue;
    const box = column.getBoundingClientRect();
    // Hidden (a mode not shown): nothing seen to hold.
    if (!box.width) continue;
    const pad = parseFloat(getComputedStyle(column).paddingLeft) || 0;
    starts.set(el, {
      x: box.left + column.clientLeft + pad - origin.left,
      y: el.getBoundingClientRect().top - origin.top,
    });
  }
  return starts;
}

/** What each carrier holds: how far it was from where the end layout
 *  puts it. Under half a pixel both ways is nothing to carry. */
export function carriedBy(
  before: Map<HTMLElement, Start>,
  after: Map<HTMLElement, Start>,
): Carried[] {
  const carried: Carried[] = [];
  for (const [el, was] of before) {
    const now = after.get(el);
    if (!now) continue;
    const by = { x: was.x - now.x, y: was.y - now.y };
    if (Math.abs(by.x) >= 0.5 || Math.abs(by.y) >= 0.5)
      carried.push({ el, by });
  }
  return carried;
}
