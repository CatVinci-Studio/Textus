import { useEffect, type RefObject } from "react";
import { TOUCH_SLOP_PX, releasePace } from "../../platform/utils/gesture";
import { RELEASE_SPEED_OVER_MS } from "../../platform/utils/timing";
import { slide } from "../motion/flip";

/** A sheet let go this far down its own height closes, however slowly. */
const CLOSES_PAST = 1 / 3;

/** What a sheet does when the finger that pulled it `dy` px down lets go,
 *  having gone `lastDy` px in its last `lastMs`: it closes when thrown
 *  down or left past a third of its height, quickly when flicked; pushed
 *  back up, or let go short, it goes back. */
export function sheetRelease(
  dy: number,
  height: number,
  lastDy: number,
  lastMs: number,
): "back" | "close" | "close-quick" {
  if (lastDy < 0) return "back";
  const pace = releasePace(lastDy, lastMs);
  if (pace === "quick") return "close-quick";
  return pace || dy > height * CLOSES_PAST ? "close" : "back";
}

/** Whether a drag down from `target` is something else's inside `sheet`:
 *  a list scrolled off its top, or a part that takes drags itself (the
 *  table's size grid). */
function taken(target: EventTarget | null, sheet: HTMLElement): boolean {
  for (
    let el = target instanceof Element ? target : null;
    el && el !== sheet;
    el = el.parentElement
  ) {
    if (el.scrollTop > 0) return true;
    if (getComputedStyle(el).touchAction === "none") return true;
  }
  return false;
}

/**
 * A phone's sheet pulled down by a finger: it follows the finger, and let
 * go it closes or goes back (sheetRelease). `data-pace="quick"` on its
 * scrim shortens the exit a flick starts (sheet.css).
 */
export function useSheetDrag(
  sheet: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let dy = 0;
    // Where the finger was a moment ago, for its speed as it lets go.
    let trail: { y: number; at: number }[] = [];
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      pulling = false;
      dy = 0;
      start =
        e.touches.length === 1 && t && !taken(e.target, el)
          ? { x: t.clientX, y: t.clientY }
          : null;
      trail = t ? [{ y: t.clientY, at: e.timeStamp }] : [];
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      const by = t.clientY - start.y;
      if (!pulling) {
        const across = Math.abs(t.clientX - start.x);
        if (by < TOUCH_SLOP_PX || by < across) {
          // Upward or sideways first: not a pull, for this touch.
          if (by < -TOUCH_SLOP_PX || across > TOUCH_SLOP_PX) start = null;
          return;
        }
        pulling = true;
      }
      // The page behind, and the sheet's own scroll, stay put.
      if (e.cancelable) e.preventDefault();
      dy = Math.max(0, by);
      el.style.translate = `0px ${dy}px`;
      trail.push({ y: t.clientY, at: e.timeStamp });
      while (
        trail.length > 2 &&
        e.timeStamp - trail[1].at >= RELEASE_SPEED_OVER_MS
      )
        trail.shift();
    };
    const up = (e: TouchEvent) => {
      if (!pulling) return void (start = null);
      pulling = false;
      start = null;
      const t = e.changedTouches[0];
      const from = trail[0];
      const lastDy = t && from ? t.clientY - from.y : 0;
      const lastMs = from ? e.timeStamp - from.at : 0;
      const does = sheetRelease(dy, el.offsetHeight, lastDy, lastMs);
      if (does === "back") {
        el.style.translate = "";
        slide(el, 0, dy, {
          duration: "--dur-base",
          easing: "--ease-land",
          onTranslate: true,
        });
        return;
      }
      // It leaves from where the finger left it (its exit moves it on).
      if (does === "close-quick")
        el.parentElement?.setAttribute("data-pace", "quick");
      onClose();
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", up);
    el.addEventListener("touchcancel", up);
    return () => {
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", up);
    };
  }, [sheet, onClose]);
}
