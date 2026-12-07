import type { MouseEvent, PointerEvent } from "react";

/**
 * Props that run `action` on a press without taking focus from the field
 * being typed in, for every kind of pointer alike. Focus moves as the
 * default of pointerdown (and of the mousedown a touch is followed by), so
 * both are cancelled; the action runs on the click, which the engine sends
 * only for a tap, never for a touch that scrolled the list or strip.
 */
export function keepingFocus(action: () => void) {
  return {
    onPointerDown: (e: PointerEvent) => e.preventDefault(),
    onMouseDown: (e: MouseEvent) => e.preventDefault(),
    onClick: action,
  };
}
