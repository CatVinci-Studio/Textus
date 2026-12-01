import { useEffect, useRef, useSyncExternalStore } from "react";
import { typingOutsideDocument } from "../../engine/controls/edit-in-focus";
import { hasNativeMenuBar } from "../../platform/capabilities";
import { menuIpc } from "../../platform/ipc";
import type { MenuKeyScope } from "../../platform/bindings/app";
import {
  subscribeTracking,
  trackingShown,
} from "../../ai/margin/track-changes-state";
import {
  nativeMenuChecks,
  type MenuChecks,
} from "../../registry/menu/app-menu-model";

/**
 * What a Mac's menu bar shows of the window in front - its check marks
 * and where its keys are - as one snapshot this window pushes: as it
 * changes while the window is in front, and whole as the window comes to
 * the front. The bar is the app's, not the window's; the backend keeps
 * nothing of its own (src-tauri/src/menu: set_menu_checks, scope.rs).
 */

/** Where this window's keys are: the bar turns off what would act behind
 *  a dialog or a text field, and nothing in the page swallows those keys. */
export function keyScopeNow(): MenuKeyScope {
  if (document.documentElement.hasAttribute("data-modal-open")) return "modal";
  return typingOutsideDocument() ? "field" : "document";
}

interface Snapshot {
  checks: string;
  scope: MenuKeyScope;
}

const SENDS: {
  [K in keyof Snapshot]: (value: Snapshot[K]) => Promise<unknown>;
} = {
  checks: (checks) =>
    menuIpc.setMenuChecks(JSON.parse(checks) as Record<string, boolean>),
  scope: (scope) => menuIpc.setMenuKeyScope(scope),
};

/** Sends what of `now` differs from `sent` (all of it with no `sent`). */
export function sendSnapshot(now: Snapshot, sent: Snapshot | null): void {
  for (const key of Object.keys(SENDS) as (keyof Snapshot)[])
    if (!sent || sent[key] !== now[key])
      void (SENDS[key] as (v: unknown) => Promise<unknown>)(now[key]).catch(
        () => {},
      );
}

/** Keeps the bar showing this window while it is in front. */
export function useFrontWindowMenu(checks: MenuChecks): void {
  // Edit › Track My Changes: the document on screen's, not the window's.
  const trackChanges = useSyncExternalStore(subscribeTracking, trackingShown);
  const key = JSON.stringify(nativeMenuChecks({ ...checks, trackChanges }));
  const latest = useRef(key);
  latest.current = key;
  const push = useRef<(whole: boolean) => void>(() => {});
  useEffect(() => {
    if (!hasNativeMenuBar) return;
    let sent: Snapshot | null = null;
    push.current = (whole) => {
      if (!document.hasFocus()) return;
      const now = { checks: latest.current, scope: keyScopeNow() };
      sendSnapshot(now, whole ? null : sent);
      sent = now;
    };
    // After the focus has landed, and a dialog's mark with it.
    const moved = () => queueMicrotask(() => push.current(false));
    const front = () => push.current(true);
    const dialogs = new MutationObserver(() => push.current(false));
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
      push.current = () => {};
    };
  }, []);
  useEffect(() => push.current(false), [key]);
}
