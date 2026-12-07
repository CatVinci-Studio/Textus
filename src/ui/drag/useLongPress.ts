import { useEffect, useRef, useState } from "react";
import { holdStill } from "./hold-drag";

/**
 * A finger held still on a row, and where: the app's one hold (holdStill).
 * iOS fires no contextmenu for a long press in a web view, so this is the
 * row's menu there; the click after lifting is swallowed. With `onHold`,
 * the point goes there instead of into `at`.
 */
export function useLongPress(onHold?: (at: { x: number; y: number }) => void) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const fired = useRef(false);

  const cancel = () => {
    stop.current?.();
    stop.current = null;
  };
  // A row gone under the finger doesn't open its menu afterwards.
  useEffect(() => cancel, []);

  return {
    at,
    close: () => setAt(null),
    consumeClick: () => {
      const was = fired.current;
      fired.current = false;
      return was;
    },
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType !== "touch") return;
        const point = { x: e.clientX, y: e.clientY };
        fired.current = false;
        cancel();
        stop.current = holdStill(e.nativeEvent, {
          held: () => {
            stop.current = null;
            fired.current = true;
            if (onHold) onHold(point);
            else setAt(point);
          },
        });
      },
      // A lift after the hold sends no tap: its mousedown would close the
      // menu the hold just opened. No click comes to consume `fired` then.
      onTouchEnd: (e: React.TouchEvent) => {
        if (fired.current && e.cancelable) {
          e.preventDefault();
          fired.current = false;
        }
      },
      // A cancelled touch sends no click either.
      onTouchCancel: () => {
        fired.current = false;
      },
    },
  };
}
