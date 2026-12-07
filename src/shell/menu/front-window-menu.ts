import { useEffect, useRef, useSyncExternalStore } from "react";
import { typingOutsideDocument } from "../../ui/controls/edit-in-focus";
import {
  modalOpen,
  onScopesChanged,
} from "../../platform/utils/keys/key-router";
import { hasNativeMenuBar } from "../../platform/capabilities";
import { menuIpc } from "../../platform/ipc";
import type { MenuKeyScope } from "../../platform/bindings/window";
import {
  subscribeTracking,
  trackingShown,
} from "../../panels/ai/margin/track-changes-state";
import {} from "../../ui/registry/menu/app-menu-model";
import {
  nativeMenuChecks,
  type MenuChecks,
} from "../../ui/registry/menu/command-state";

/**
 * What a Mac's menu bar shows of the window in front - its check marks
 * and where its keys are - as one snapshot this window pushes: as it
 * changes while the window is in front, and whole as the window comes to
 * the front. The bar is the app's, not the window's: the backend keeps
 * each window's key scope and shows the focused one's (src-tauri/src/menu:
 * set_menu_checks, scope.rs). A window with no menu checks of its own (the
 * detached chat) reports its key scope alone (useMenuKeyScope).
 */

/** Where this window's keys are: the bar turns off what would act behind
 *  a dialog or a text field, and nothing in the page swallows those keys. */
export function keyScopeNow(): MenuKeyScope {
  if (modalOpen()) return "modal";
  return typingOutsideDocument() ? "field" : "document";
}

interface Snapshot {
  /** The View menu's checks, as JSON; null for a window without them. */
  checks: string | null;
  scope: MenuKeyScope;
}

const SENDS: {
  [K in keyof Snapshot]: (value: Snapshot[K]) => Promise<unknown>;
} = {
  checks: (checks) =>
    checks === null
      ? Promise.resolve()
      : menuIpc.setMenuChecks(JSON.parse(checks) as Record<string, boolean>),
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

/**
 * Pushes `snapshot()` while this window is in front: what changed as the
 * focus moves or a layer opens or closes, the whole of it as the window
 * comes to the front. Returns `push` (for a change only the caller
 * sees) and the stop.
 */
function watchFrontWindow(snapshot: () => Snapshot) {
  let sent: Snapshot | null = null;
  const push = (whole: boolean) => {
    if (!document.hasFocus()) return;
    const now = snapshot();
    sendSnapshot(now, whole ? null : sent);
    sent = now;
  };
  // After the focus has landed.
  const moved = () => queueMicrotask(() => push(false));
  const front = () => push(true);
  const unscoped = onScopesChanged(moved);
  document.addEventListener("focusin", moved);
  document.addEventListener("focusout", moved);
  window.addEventListener("focus", front);
  front();
  return {
    push,
    stop: () => {
      unscoped();
      document.removeEventListener("focusin", moved);
      document.removeEventListener("focusout", moved);
      window.removeEventListener("focus", front);
    },
  };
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
    const watch = watchFrontWindow(() => ({
      checks: latest.current,
      scope: keyScopeNow(),
    }));
    push.current = watch.push;
    return () => {
      watch.stop();
      push.current = () => {};
    };
  }, []);
  useEffect(() => push.current(false), [key]);
}

/** A window with no checks of its own (the detached chat) tells the bar
 *  where its keys are, as it moves. */
export function useMenuKeyScope(): void {
  useEffect(() => {
    if (!hasNativeMenuBar) return;
    return watchFrontWindow(() => ({ checks: null, scope: keyScopeNow() }))
      .stop;
  }, []);
}
