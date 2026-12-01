import { canHaptic } from "../../platform/capabilities";
import { nativeFiles } from "../../platform/native-files";
import { DRAG_START_PX, TOUCH_SLOP_PX } from "../../utils/gesture";
import { trackDrag } from "./pointer-drag";
import { HOLD_MS } from "../../utils/timing";

interface HoldDragHandlers {
  /** Held long enough: it lifts, ready to drag. */
  lift?: () => void;
  move: (x: number, y: number, e: PointerEvent) => void;
  /** Let go after it moved (`dropped` false: cancelled). */
  end: (x: number, y: number, dropped: boolean, e?: PointerEvent) => void;
  /** Lifted and let go where it was: the long press's own answer (a menu). */
  held?: (x: number, y: number) => void;
}

/**
 * A finger resting on `down`'s place for `ms`: `held` runs, after a tap of
 * the device. A move past the touch slop or a second finger (a pinch) gives
 * the press back to the page; let go before then, `tapped` runs. Every
 * hold in the app is this one, HOLD_MS long. Returns the stop (what was
 * pressed went away).
 */
export function holdStill(
  down: PointerEvent,
  { held, tapped }: { held: () => void; tapped?: () => void },
): () => void {
  const from = { x: down.clientX, y: down.clientY };
  const stop = () => {
    clearTimeout(timer);
    window.removeEventListener("pointermove", moved);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("pointerdown", other, true);
  };
  const up = () => {
    stop();
    tapped?.();
  };
  const other = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) stop();
  };
  const moved = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > TOUCH_SLOP_PX)
      stop();
  };
  const timer = setTimeout(() => {
    stop();
    if (canHaptic) nativeFiles.haptic();
    held();
  }, HOLD_MS);
  window.addEventListener("pointermove", moved);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("pointerdown", other, true);
  return stop;
}

/**
 * A finger's press that becomes a drag once it has held still (`holdStill`).
 * Lifted, the finger carries it; let go without moving, it was a long press.
 */
export function holdToDrag(
  down: PointerEvent,
  handlers: HoldDragHandlers,
): void {
  const from = { x: down.clientX, y: down.clientY };
  holdStill(down, {
    held: () => {
      handlers.lift?.();
      let travelled = false;
      trackDrag(
        down,
        {
          move: (x, y, e) => {
            travelled ||= Math.hypot(x - from.x, y - from.y) >= DRAG_START_PX;
            if (travelled) handlers.move(x, y, e);
          },
          end: (x, y, dropped, e) => {
            if (!travelled && dropped && handlers.held) handlers.held(x, y);
            else handlers.end(x, y, travelled && dropped, e);
          },
        },
        { started: true },
      );
    },
  });
}
