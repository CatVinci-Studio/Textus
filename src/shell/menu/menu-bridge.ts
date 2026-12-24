import { useEffect, useLayoutEffect, useRef } from "react";
import {
  OPEN_AGENT_PANEL_EVENT,
  SHOW_SIDEBAR_TAB_EVENT,
} from "../../platform/utils/events";
import { menuIpc, windowIpc } from "../../platform/ipc";
import { typingOutsideDocument } from "../../ui/controls/edit-in-focus";
import { hasNativeMenuBar } from "../../platform/capabilities";
import { nativeMenuAccelerators, nativeMenuLabels } from "./native-menu-text";
import { listenToThisWindow, unlistenAll } from "../../platform/events";
import { runAppCommand } from "../../ui/registry/commands";
import {
  COMMANDS,
  actsOnDocument,
} from "../../platform/commands/command-table";
import { FAMILY_EVENTS } from "../../platform/menu-events";
import type { Strings } from "../../platform/i18n/strings";
import type { Shortcuts } from "../../platform/prefs/SettingsContext";
import { themeChoices } from "../../platform/prefs/builtin-themes";
import { pickIsland } from "../../ui/layout/island-numbers";
import { islandKeyOf } from "./island-key";

interface MenuBridgeHandlers {
  /** The heading keys: with the islands' numbers up they go to an island. */
  shortcuts: Shortcuts;
  t: Strings;
  /** Opens the sidebar on the tab with this id. */
  showSidebarTab: (id: string) => void;
  /** Opens Textus AI's panel; left open if it is. */
  onOpenAgentPanel: () => void;
  openRecentFile: (path: string) => Promise<void>;
}

/** The window events the backend sends a menu item as, each with the
 *  start of the command it runs: "menu-<id>" for one of the table's, one
 *  event for a family ("menu-insert-block", the kind as its payload). */
export function menuEvents(): [event: string, id: string][] {
  const families = FAMILY_EVENTS.map(([prefix]) => prefix);
  return [
    ...COMMANDS.filter(
      (command) =>
        !command.backend &&
        !families.some((prefix) => command.id.startsWith(prefix)),
    ).map((command): [string, string] => [`menu-${command.id}`, command.id]),
    ...FAMILY_EVENTS.map(([prefix, event]): [string, string] => [
      event,
      prefix,
    ]),
  ];
}

/**
 * Runs the command a menu item sent, as a click on it means it: an item
 * that acts on the document does nothing for a field typed in elsewhere (a
 * Mac's menu takes its key from that field too).
 */
function runFromMenu(id: string, shortcuts: Shortcuts): void {
  if (id.startsWith("insert-block:")) {
    // A Mac's menu takes ⌘1–⌘6 before the page: with the islands' numbers
    // up, the heading it sends is that island's key.
    const island = islandKeyOf(id.slice("insert-block:".length), shortcuts);
    if (island && pickIsland(island)) return;
  }
  if (actsOnDocument(id) && typingOutsideDocument()) return;
  runAppCommand(id);
}

/** Subscribes the window to the menu events from Rust: every one runs its
 *  command by name (commands/runners.ts). */
export function useMenuBridge(handlers: MenuBridgeHandlers): void {
  // Subscribed once: re-subscribing raced Tauri's async unlisten, so one
  // click could run several times.
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    const h = () => latest.current;
    return unlistenAll(
      ...menuEvents().map(([event, id]) =>
        listenToThisWindow<string | null>(event, ({ payload }) =>
          runFromMenu(
            id.endsWith(":") ? id + (payload ?? "") : id,
            h().shortcuts,
          ),
        ),
      ),
      // A project's documents from the start page, in order: the last in front.
      listenToThisWindow<string[]>("open-project-documents", (event) => {
        void (async () => {
          for (const path of event.payload) await h().openRecentFile(path);
        })();
      }),
      listenToThisWindow(OPEN_AGENT_PANEL_EVENT, () => h().onOpenAgentPanel()),
    );
  }, []);

  // A plugin's layout.showSidebarTab.
  useEffect(() => {
    const show = (e: Event) => {
      const id = (e as CustomEvent<unknown>).detail;
      if (typeof id === "string") latest.current.showSidebarTab(id);
    };
    window.addEventListener(SHOW_SIDEBAR_TAB_EVENT, show);
    return () => window.removeEventListener(SHOW_SIDEBAR_TAB_EVENT, show);
  }, []);

  // The native macOS menu bar is built in English; it takes the UI's
  // language from these labels.
  const { t } = handlers;
  useEffect(() => {
    if (hasNativeMenuBar) void menuIpc.setMenuLabels(nativeMenuLabels(t));
  }, [t]);

  // A menu item chosen with no window open (by id): Rust opened this window
  // to carry it out. Taken once, so no later window repeats it.
  useEffect(() => {
    windowIpc
      .takePendingMenuEvent()
      .then((id) => {
        if (id) runAppCommand(id);
      })
      .catch(() => {});
  }, []);
}

/** Sends the macOS menu bar's accelerators from Settings › Shortcuts. */
export function useNativeMenuAccelerators(shortcuts: Shortcuts) {
  const key = JSON.stringify(nativeMenuAccelerators(shortcuts));
  useEffect(() => {
    if (!hasNativeMenuBar) return;
    void menuIpc
      .setMenuAccelerators(JSON.parse(key) as Record<string, string>)
      .catch(() => {});
  }, [key]);
}

/** Sends the macOS menu bar the themes View › Editor theme lists, as they
 *  are installed or removed; which one is ticked goes with the checks. */
export function useNativeMenuThemes(
  t: Strings,
  installed: readonly { id: string; name: string }[],
) {
  const key = JSON.stringify(themeChoices(t, installed));
  useEffect(() => {
    if (!hasNativeMenuBar) return;
    void menuIpc
      .setMenuThemes(JSON.parse(key) as { id: string; name: string }[])
      .catch(() => {});
  }, [key]);
}
