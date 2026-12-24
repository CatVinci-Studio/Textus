import { emitToWindow } from "./events";
import { thisWindow } from "./this-window";
import type { NativeMenuId } from "../ui/registry/menu/app-menu-model";
import { menuIpc } from "./ipc";

/** The families of menu ids the backend sends under one event, the rest
 *  of the id as its payload (src-tauri/src/menu.rs, dispatch). */
export const FAMILY_EVENTS: readonly [prefix: string, event: string][] = [
  ["help-doc:", "menu-open-help"],
  ["insert-block:", "menu-insert-block"],
  ["toggle-mark:", "menu-toggle-mark"],
  ["plugin-command:", "menu-plugin-command"],
  ["export-pandoc:", "menu-export-pandoc"],
  ["plugin-export:", "menu-export-plugin"],
  ["recent-folder:", "menu-open-recent-folder"],
  ["recent:", "menu-open-recent"],
  ["theme:", "menu-theme"],
];

/** The window event and payload a menu id is sent as, as the backend's
 *  dispatch sends it to the window in front. */
export function menuEventOf(id: string): [string, string | undefined] {
  const hit = FAMILY_EVENTS.find(([prefix]) => id.startsWith(prefix));
  return hit ? [hit[1], id.slice(hit[0].length)] : [`menu-${id}`, undefined];
}

/**
 * iOS has no native menu, so this turns a phone menu id into the window
 * event the menu bridge listens for and sends it to this webview.
 */
export function emitMenuEvent(id: NativeMenuId): void {
  const [event, payload] = menuEventOf(id);
  emitToThisWindow(event, payload);
}

/** A menu event sent to this window only, as its own menu item would. */
export function emitToThisWindow(event: string, payload?: unknown): void {
  // Addressed to the WebviewWindow: a bare label is AnyLabel, which on iOS
  // delivered the event twice, so every toggle undid itself.
  // A window's one webview carries the window's label.
  const { label } = thisWindow();
  void emitToWindow({ kind: "WebviewWindow", label }, event, payload);
}

/**
 * A menu item run from inside this window, as a native menu click would be.
 * Close Window closes this window itself, since a window focused in its
 * webview may report no focus; close() still asks about unsaved tabs.
 */
export function runMenuItemHere(id: string): Promise<void> {
  if (id === "close-window") return thisWindow().close();
  return menuIpc.triggerMenuItem(id);
}
