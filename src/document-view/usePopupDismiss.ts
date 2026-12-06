import { useEffect } from "react";
import { onPinchBegins } from "../engine/zoom/tab-zoom";

/** Fixed-position popups close when the page moves under them, since they
 *  would point at the wrong text. A phone's, not on the text, are exempt. */
export function usePopupDismiss({
  anyPopup,
  setMenu,
  hideGrammar,
  settingsRef,
}: {
  anyPopup: boolean;
  /** The context menu's state setter (stable); called with null. */
  setMenu: (menu: null) => void;
  hideGrammar: () => void;
  settingsRef: { readonly current: { typewriterMode: boolean } };
}) {
  useEffect(() => {
    if (!anyPopup) return;
    const close = () => {
      setMenu(null);
      hideGrammar();
    };
    // Typewriter mode scrolls on every caret move, so there a scroll only
    // closes the menu. A menu scrolling inside itself stays open.
    const onScroll = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(".floating-surface"))
        return;
      setMenu(null);
      if (!settingsRef.current.typewriterMode) hideGrammar();
    };
    // Heard from the next frame: the scroll that brought the text into view
    // as the popup opened (a slip picked from the corner's list, the caret
    // moved onto an underline off screen) is reported only then, and the
    // popup was placed after it.
    const armed = requestAnimationFrame(() =>
      window.addEventListener("scroll", onScroll, true),
    );
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    const unhearPinch = onPinchBegins(close);
    return () => {
      unhearPinch();
      cancelAnimationFrame(armed);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [anyPopup, setMenu, hideGrammar, settingsRef]);
}
