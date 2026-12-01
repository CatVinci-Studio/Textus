import { TOUCH_SLOP_PX } from "../gesture";
import { useRef, useState } from "react";
import { LONG_PRESS_MS } from "../timing";

/**
 * A touch held still on a row, and where. iOS fires no contextmenu for a long
 * press in a web view, so this times it; the click after lifting is swallowed.
 * With `onHold`, the point goes there instead of into `at`.
 */
export function useLongPress(onHold?: (at: { x: number; y: number }) => void) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  return {
    at,
    close: () => setAt(null),
    consumeClick: () => {
      const was = fired.current;
      fired.current = false;
      return was;
    },
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        const touch = e.touches[0];
        start.current = { x: touch.clientX, y: touch.clientY };
        fired.current = false;
        cancel();
        timer.current = setTimeout(() => {
          fired.current = true;
          if (!start.current) return;
          if (onHold) onHold(start.current);
          else setAt(start.current);
        }, LONG_PRESS_MS);
      },
      onTouchMove: (e: React.TouchEvent) => {
        const touch = e.touches[0];
        const from = start.current;
        if (
          from &&
          Math.hypot(touch.clientX - from.x, touch.clientY - from.y) >
            TOUCH_SLOP_PX
        )
          cancel();
      },
      // A lift after the hold sends no tap: its mousedown would close the
      // menu the hold just opened. No click comes to consume `fired` then.
      onTouchEnd: (e: React.TouchEvent) => {
        if (fired.current && e.cancelable) {
          e.preventDefault();
          fired.current = false;
        }
        cancel();
      },
      // A cancelled touch sends no click either.
      onTouchCancel: () => {
        fired.current = false;
        cancel();
      },
    },
  };
}
