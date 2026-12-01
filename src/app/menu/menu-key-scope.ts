import { useEffect } from "react";
import { typingOutsideDocument } from "../../engine/controls/edit-in-focus";
import { hasNativeMenuBar } from "../../platform/capabilities";
import { menuIpc } from "../../platform/ipc";
import type { MenuKeyScope } from "../../platform/bindings/app";

/**
 * Where this window's keys are, for a Mac's menu bar: it takes its key
 * equivalents whatever the page's focus, so the backend turns off what
 * would act behind a dialog or a text field (src-tauri/src/menu/scope.rs)
 * - nothing in the page needs to swallow those keys.
 */
export function keyScopeNow(): MenuKeyScope {
  if (document.documentElement.hasAttribute("data-modal-open")) return "modal";
  return typingOutsideDocument() ? "field" : "document";
}

/** Sends the scope as the focus moves and dialogs open, and again as the
 *  window comes to the front: the bar is the app's, not the window's. */
export function useMenuKeyScope(): void {
  useEffect(() => {
    if (!hasNativeMenuBar) return;
    let sent: MenuKeyScope | null = null;
    const send = () => {
      if (!document.hasFocus()) return;
      const now = keyScopeNow();
      if (now === sent) return;
      sent = now;
      void menuIpc.setMenuKeyScope(now).catch(() => {});
    };
    // After the focus has landed, and a dialog's mark with it.
    const moved = () => queueMicrotask(send);
    const front = () => {
      sent = null;
      send();
    };
    const dialogs = new MutationObserver(send);
    dialogs.observe(document.documentElement, {
      attributeFilter: ["data-modal-open"],
    });
    document.addEventListener("focusin", moved);
    document.addEventListener("focusout", moved);
    window.addEventListener("focus", front);
    front();
    return () => {
      dialogs.disconnect();
      document.removeEventListener("focusin", moved);
      document.removeEventListener("focusout", moved);
      window.removeEventListener("focus", front);
    };
  }, []);
}
