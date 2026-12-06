import { ownerOf } from "../../../engine/scroll/scroll-owner";
import { scaledPx } from "../../../engine/tokens/chrome-scale";
import { useEffect, type RefObject } from "react";

/** Breathing room kept between the panel's edge and the viewport edge. */
const MARGIN = 14;

/**
 * Brings `panel` (a box on screen) wholly into `scroller`'s view down to
 * `bottom` (the dock's top, else the scroller's), `margin` clear of the
 * edges, by the page's scroll owner. A panel taller than that shows its
 * bottom, where the composer and the accept/reject bar are.
 */
export function revealIn(
  scroller: HTMLElement,
  panel: { top: number; bottom: number },
  bottom = scroller.getBoundingClientRect().bottom,
  margin = scaledPx(MARGIN),
): void {
  const area = scroller.getBoundingClientRect();
  const foot = area.bottom - bottom + margin;
  const tall = panel.bottom - panel.top > bottom - area.top - 2 * margin;
  ownerOf(scroller)?.goTo(panel, tall ? "bottom" : "nearest", {
    margin: tall ? foot : margin,
    foot,
  });
}

/**
 * Keeps the Quick Ask panel inside the editor's scroll viewport: on open, and
 * whenever it grows (reply summary, accept/reject bar). After the open, only
 * while part of it is on screen, so it never drags a scrolled-away document
 * back.
 */
export function useQuickAskReveal(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const scroller = el.closest<HTMLElement>(".editor-scroll");
    if (!scroller) return;

    const reveal = (force: boolean) => {
      const panel = el.getBoundingClientRect();
      if (panel.height === 0) return; // not laid out (hidden tab)
      const view = scroller.getBoundingClientRect();
      const onScreen = panel.bottom > view.top && panel.top < view.bottom;
      if (!force && !onScreen) return;
      revealIn(scroller, panel);
    };

    reveal(true);
    // Height changes: the reply summary arriving, the pending bar appearing,
    // the composer's textarea auto-growing as the user types.
    const observer = new ResizeObserver(() => reveal(false));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
}
