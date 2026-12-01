import { useEffect, useLayoutEffect, useRef } from "react";
import { pushKeyScope, type KeyPress } from "../keys/key-router";

/// "Click outside (or press Escape) to close" for menus and popovers - the
/// one way every overlay closes; attach the ref to the element holding both
/// the overlay and its opener. `open` matters: a mounted closed menu would
/// otherwise swallow every Escape. `inside`: more elements that count as
/// inside - a selector (a review note's badge) or the element itself (the
/// button a menu hangs from).
export function useCloseOnOutsideClick<T extends HTMLElement>(
  onClose: () => void,
  closeOnEscape = false,
  open = true,
  inside: string | HTMLElement | null = "",
) {
  const ref = useRef<T>(null);

  // Escape from the commit that shows it: a key pressed the moment it
  // opens is already its. A layer over the window's keys (key-router.ts):
  // one Escape closes the innermost overlay only. Pressed outside it (the
  // editor keeps focus under its context menu) it is taken first, before
  // the editor's own Escape; inside, a field in the overlay keeps it.
  useLayoutEffect(() => {
    if (!open || !closeOnEscape) return;
    const escape = (press: KeyPress) => {
      if (press.combo !== "escape") return false;
      onClose();
      return true;
    };
    const outside = (target: Node | null) =>
      !target || (!ref.current?.contains(target) && !isInside(target, inside));
    return pushKeyScope({
      key: (press) => outside(press.target) && escape(press),
      keyLeft: escape,
    });
  }, [onClose, closeOnEscape, open, inside]);

  useEffect(() => {
    if (!open) return;
    // Both a touch's pointerdown and the mousedown WebKit may synthesise
    // after it reach here; the overlay closes once.
    let closed = false;
    function onPointerDown(e: MouseEvent) {
      if (closed) return;
      // A mouse press is handled at its mousedown.
      if (
        e.type === "pointerdown" &&
        (e as PointerEvent).pointerType === "mouse"
      )
        return;
      const target = e.target as Node;
      // Selects, the app menu and InfoTips are portalled to <body>; a click in
      // them still counts as inside.
      if (isInside(target, inside)) return;
      // Without an element of its own, `inside` alone says what is in.
      if (ref.current ? !ref.current.contains(target) : !!inside) {
        closed = true;
        onClose();
        // A finger's tap outside only closes it, as iOS's menus do: its
        // click would otherwise reach what lies under (a tab's +).
        if ((e as PointerEvent).pointerType === "touch") swallowClick();
      }
    }
    // A tick later: the press that opened it is not one outside it.
    const id = setTimeout(() => {
      document.addEventListener("mousedown", onPointerDown, true);
      // iOS sends no mousedown for a tap on something not clickable; a touch's
      // pointerdown arrives wherever it lands.
      document.addEventListener("pointerdown", onPointerDown, true);
    }, 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onClose, open, inside]);

  return ref;
}

/** Selects, the app menu and InfoTips are portalled to <body>: in them is
 *  inside too, as is anything `inside` names. */
function isInside(target: Node, inside: string | HTMLElement | null): boolean {
  if (inside instanceof HTMLElement && inside.contains(target)) return true;
  const named = typeof inside === "string" && inside ? `, ${inside}` : "";
  return (
    target instanceof Element &&
    !!target.closest(
      `[data-floating-select], [data-floating-menu], [data-floating-tip]${named}`,
    )
  );
}

/** Drops the click the current tap is about to make, and no other: a
 *  press that turned into a scroll makes none, and the next tap's own
 *  press ends the wait. */
function swallowClick() {
  const drop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    done();
  };
  const done = () => {
    window.removeEventListener("click", drop, true);
    window.removeEventListener("pointerdown", next, true);
    clearTimeout(timer);
  };
  // Added after this press's own listeners have run.
  const next = () => done();
  window.addEventListener("click", drop, true);
  setTimeout(() => window.addEventListener("pointerdown", next, true), 0);
  const timer = setTimeout(done, 2000);
}
