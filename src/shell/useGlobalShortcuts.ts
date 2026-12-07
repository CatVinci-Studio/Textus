import { heldByPlugin } from "../panels/plugins/contributions/key-holder";
import { useEffect } from "react";
import { useLatest } from "../platform/utils/hooks/useLatest";
import { cycleRegion, trackRegionFocus } from "./regions";
import {
  useSettings,
  type HeadingAction,
  type Settings,
} from "../platform/prefs/SettingsContext";
import { adjacentTabId, type DocTab } from "../editor/document/doc-tabs";
import { isMacPlatform, isWindowsPlatform, modIsMeta } from "../platform/os";
import { macTabStep } from "../ui/registry/fixed-shortcuts";
import { runLocalMenuAction, runMenuAction } from "./menu/app-menu-actions";
import {
  canOpenFolder,
  hasAppMenu,
  hasNativeMenuBar,
} from "../platform/capabilities";
import { commandForCombo } from "../ui/registry/commands";
import { menuKeys } from "../ui/registry/menu/menu-keys";
import type { MenuPlatform } from "../platform/commands/command-table";
import {
  TRIGGER_COMPLETION_EVENT,
  TRIGGER_GRAMMAR_CHECK_EVENT,
  TOGGLE_FLOATING_CHAT_EVENT,
  INSERT_BLOCK_EVENT,
  sendAppEvent,
} from "../platform/utils/events";
import { actionForCombo, type AppActionHandlers } from "./menu/app-actions";
import { islandNumbersShown, pickIsland } from "../ui/layout/island-numbers";
import { afterComposition } from "../platform/utils/ime";
import {
  bindKeys,
  pushKeyScope,
  type KeyBinding,
  type KeyPress,
} from "../platform/utils/keys/key-router";

/** The heading shortcuts, by the block kind they apply. */
const HEADING_KINDS: [HeadingAction, string][] = [
  ["setHeading1", "h1"],
  ["setHeading2", "h2"],
  ["setHeading3", "h3"],
  ["setHeading4", "h4"],
  ["setHeading5", "h5"],
  ["setHeading6", "h6"],
  ["setParagraph", "paragraph"],
];

/** New File's second key, which no menu item carries. */
const NEW_FILE_TOO = "mod+t";

/** The menu table's platform this page reads keys for. An iPad's keyboard
 *  is a Mac's. */
const MENU_PLATFORM: MenuPlatform =
  isMacPlatform() || modIsMeta()
    ? "mac"
    : isWindowsPlatform()
      ? "windows"
      : "linux";

/** What the window's bindings work with, read as a key runs one. */
export interface WindowKeyContext {
  settings: Settings;
  tabs: readonly DocTab[];
  activeTabId: string;
  setActiveTabId: (id: string) => void;
  actions: AppActionHandlers;
  searchFiles: () => void;
  showSidebarTab: (id: string) => void;
}

const inTextField = (press: KeyPress) =>
  !!press.target?.closest("input, textarea");

/** The tab a key steps to (Ctrl+Tab, ⌘⇧]), or null for another key. */
function tabStep(press: KeyPress, ctx: WindowKeyContext): 1 | -1 | null {
  const { shortcuts } = ctx.settings;
  return (
    macTabStep(press.event, modIsMeta()) ??
    (press.combo === shortcuts.nextTab
      ? 1
      : press.combo === shortcuts.previousTab
        ? -1
        : null)
  );
}

const headingOf = (press: KeyPress, ctx: WindowKeyContext) =>
  HEADING_KINDS.find(
    ([action]) => press.combo === ctx.settings.shortcuts[action],
  );

/** A configurable key's event, by the shortcut's name. */
const KEY_EVENTS: [keyof Settings["shortcuts"], () => void][] = [
  ["triggerCompletion", () => sendAppEvent(TRIGGER_COMPLETION_EVENT)],
  ["triggerGrammarCheck", () => sendAppEvent(TRIGGER_GRAMMAR_CHECK_EVENT)],
  ["toggleFloatingChat", () => sendAppEvent(TOGGLE_FLOATING_CHAT_EVENT)],
];

/** The sidebar tabs a key of their own shows, by the shortcut's name. */
const SIDEBAR_KEYS = [
  ["showFiles", "tree"],
  ["showOutline", "outline"],
] as const;

/**
 * The window's keys, in the order they are asked: precedence is this
 * list. `ctx` is read as a key runs one.
 */
export function windowBindings(
  ctx: () => WindowKeyContext,
  platform: MenuPlatform = MENU_PLATFORM,
  pageHasMenuKeys = !hasNativeMenuBar,
): KeyBinding[] {
  const shortcut = (name: keyof Settings["shortcuts"]) => (press: KeyPress) =>
    press.combo === ctx().settings.shortcuts[name];
  // A native menu bar (a Mac's) answers the menu's keys itself.
  const menu = pageHasMenuKeys ? menuKeys(platform) : [];
  return [
    // With the islands' numbers up, ⌘1–⌘6 goes to an island, from a text
    // field too (the AI's): never a heading.
    {
      test: (press) => /^mod\+[1-6]$/.test(press.combo) && islandNumbersShown(),
      run: (press) => pickIsland(Number(press.combo.slice(-1))),
    },
    {
      test: (press) => press.combo === NEW_FILE_TOO,
      run: () => runMenuAction({ native: "new-file" }),
    },
    // The menu's keys, before an editor; those it answers itself, after.
    ...menu.map((key): KeyBinding => ({
      name: `menu:${key.id}`,
      test: (press) => press.combo === key.combo,
      run: () => runMenuAction({ native: key.id }),
      afterPage: key.editor,
      always: key.always,
    })),
    // F6 / Shift+F6: the keyboard's way out of the editor, where Tab indents.
    {
      test: (press) => press.combo === "f6" || press.combo === "shift+f6",
      run: (press) => cycleRegion(press.combo === "f6" ? 1 : -1),
    },
    // The predefined native fullscreen item does nothing on Windows; macOS
    // keeps its own F11.
    {
      test: (press) =>
        hasAppMenu && platform !== "mac" && press.combo === "f11",
      run: () => runLocalMenuAction("fullscreen"),
    },
    // Before the editor, whose Tab ignores Ctrl and would indent a block.
    {
      test: (press) => tabStep(press, ctx()) !== null,
      run: (press) => {
        const { tabs, activeTabId, setActiveTabId } = ctx();
        const next = adjacentTabId(tabs, activeTabId, tabStep(press, ctx())!);
        if (next) setActiveTabId(next);
      },
    },
    // A heading acts on the document, never on a field typed in.
    {
      test: (press) => !!headingOf(press, ctx()) && !inTextField(press),
      run: (press) => {
        const kind = headingOf(press, ctx())![1];
        afterComposition(() => sendAppEvent(INSERT_BLOCK_EVENT, kind));
      },
    },
    // An action a menu item runs too, as that item does.
    {
      test: (press) => !!actionForCombo(press.combo, ctx().settings.shortcuts),
      run: (press) =>
        actionForCombo(press.combo, ctx().settings.shortcuts)!.run(
          ctx().actions,
        ),
    },
    ...KEY_EVENTS.map(([name, send]): KeyBinding => ({
      test: shortcut(name),
      run: send,
    })),
    {
      test: (press) => canOpenFolder && shortcut("searchFiles")(press),
      run: () => ctx().searchFiles(),
    },
    ...SIDEBAR_KEYS.map(([name, tab]): KeyBinding => ({
      test: shortcut(name),
      run: () => ctx().showSidebarTab(tab),
    })),
    // A command added from outside, on a combo the app hasn't taken.
    {
      test: (press) =>
        !!commandForCombo(press.combo, ctx().settings.commandShortcuts),
      run: (press) =>
        commandForCombo(press.combo, ctx().settings.commandShortcuts)!.run(),
    },
  ];
}

/** The window-wide keyboard shortcuts, fixed and configurable, bound in
 *  the key router (utils/keys/key-router.ts). */
export function useGlobalShortcuts(opts: {
  /** The window's tabs, read when a tab key is pressed. */
  tabsRef: { readonly current: readonly DocTab[] };
  activeTabId: string;
  setActiveTabId: (id: string) => void;
  /** What the actions a menu item runs too work with (app-actions.ts). */
  actions: AppActionHandlers;
  /** Opens the sidebar on its Files tab with the search box focused. */
  searchFiles: () => void;
  /** A sidebar tab's own key: that tab, or the sidebar away (#687). */
  showSidebarTab: (id: string) => void;
}): void {
  const { settings } = useSettings();
  // Read when a key runs one: the bindings are made once.
  const now = useLatest({ ...opts, settings });
  useEffect(() => {
    const ctx = (): WindowKeyContext => ({
      ...now.current,
      tabs: now.current.tabsRef.current,
    });
    // A plugin holding the keyboard (Vim, Emacs) keeps its keys from the
    // window's bindings; a dialog opened over it comes first.
    const unhold = pushKeyScope({ owns: (press) => heldByPlugin(press.event) });
    const unbind = bindKeys(windowBindings(ctx));
    const untrack = trackRegionFocus();
    return () => {
      unhold();
      unbind();
      untrack();
    };
  }, [now]);
}
