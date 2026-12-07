import { canHaptic } from "../../platform/capabilities";
import { nativeFiles } from "../../platform/native-files";
import { DRAG_START_PX, TOUCH_SLOP_PX } from "../../platform/utils/gesture";
import { trackDrag } from "./pointer-drag";
import { HOLD_MS } from "../../platform/utils/timing";

interface HoldDragHandlers {
  /** Held long enough: it lifts, ready to drag. */
  lift?: () => void;
  move: (x: number, y: number, e: PointerEvent) => void;
  /** Let go after it moved (`dropped` false: cancelled). */
  end: (x: number, y: number, dropped: boolean, e?: PointerEvent) => void;
  /** Lifted and let go where it was: the long press's own answer (a menu),
   *  after `end` has put the lift down, dropping nothing. */
  held?: (x: number, y: number) => void;
}

/**
 * A finger resting on `down`'s place for `ms`: `held` runs, after a tap of
 * the device. A move past the touch slop or a second finger (a pinch) gives
 * the press back to the page; let go before then, `tapped` runs. Every
 * hold in the app is this one, HOLD_MS long. Only the pressing pointer's
 * moves and lift count: another's (WebKit's mouse, moved under a still
 * finger when the layout changes) is not this finger. Returns the stop
 * (what was pressed went away).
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
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("pointerdown", other, true);
  };
  const mine = (e: PointerEvent) => e.pointerId === down.pointerId;
  const up = (e: PointerEvent) => {
    if (!mine(e)) return;
    stop();
    tapped?.();
  };
  const cancel = (e: PointerEvent) => mine(e) && stop();
  const other = (e: PointerEvent) => {
    if (!mine(e)) stop();
  };
  const moved = (e: PointerEvent) => {
    if (
      mine(e) &&
      Math.hypot(e.clientX - from.x, e.clientY - from.y) > TOUCH_SLOP_PX
    )
      stop();
  };
  const timer = setTimeout(() => {
    stop();
    if (canHaptic) nativeFiles.haptic();
    held();
  }, HOLD_MS);
  window.addEventListener("pointermove", moved);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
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
          // A long press ends the lift too, dropping nothing - its copy
          // under the finger and its marks taken away - before its menu.
          end: (x, y, dropped, e) => {
            const longPress = !travelled && dropped && handlers.held;
            handlers.end(x, y, travelled && dropped, e);
            if (longPress) handlers.held!(x, y);
          },
        },
        { started: true },
      );
    },
  });
}
