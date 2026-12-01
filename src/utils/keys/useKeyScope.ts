import { useLayoutEffect, useRef } from "react";
import { pushKeyScope, type KeyScope } from "./key-router";

/**
 * A scope over the window's keys while `active`, in the place it opened
 * in: it is pushed when `active` turns true and taken off when it turns
 * false or the component goes, never again in between. Its handlers are
 * read from the latest render, so a caller's inline arrows don't move it
 * above a layer opened after it (a dialog from Settings, a sheet from a
 * dialog). Which handlers it has is fixed when it opens.
 *
 * Pushed in a layout effect: a key pressed the moment it shows is its.
 */
export function useKeyScope(active: boolean, scope: KeyScope): void {
  const latest = useRef(scope);
  useLayoutEffect(() => {
    latest.current = scope;
  });
  useLayoutEffect(() => {
    if (!active) return;
    const now = latest.current;
    const read = <K extends keyof KeyScope>(key: K) =>
      now[key]
        ? (((...args: never[]) =>
            (latest.current[key] as ((...a: never[]) => unknown) | undefined)?.(
              ...args,
            )) as KeyScope[K])
        : undefined;
    return pushKeyScope({
      key: read("key"),
      keyLeft: read("keyLeft"),
      owns: read("owns"),
      close: read("close"),
      escapeFrom: read("escapeFrom"),
      escapeFirst: read("escapeFirst"),
      modal: now.modal,
    });
  }, [active]);
}
