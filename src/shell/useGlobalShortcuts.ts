import { heldByPlugin } from "../panels/plugins/contributions/key-holder";
import { useEffect } from "react";
import { useLatest } from "../platform/utils/hooks/useLatest";
import { trackRegionFocus } from "./regions";
import { useSettings, type Settings } from "../platform/prefs/SettingsContext";
import { isMacPlatform, isWindowsPlatform, modIsMeta } from "../platform/os";
import { macTabStep } from "../ui/registry/fixed-shortcuts";
import { runMenuAction } from "./menu/app-menu-actions";
import { hasNativeMenuBar } from "../platform/capabilities";
import { commandForCombo, runAppCommand } from "../ui/registry/commands";
import { menuKeys, pageKeys } from "../ui/registry/menu/menu-keys";
import type { NativeMenuId } from "../ui/registry/menu/app-menu-model";
import { canRunHere } from "../ui/registry/menu/command-state";
import {
  COMMANDS,
  MENU_ITEMS,
  type MenuPlatform,
} from "../platform/commands/command-table";
import { islandNumbersShown, pickIsland } from "../ui/layout/island-numbers";
import {
  bindKeys,
  pushKeyScope,
  type KeyBinding,
  type KeyPress,
} from "../platform/utils/keys/key-router";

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
}

const inTextField = (press: KeyPress) =>
  !!press.target?.closest("input, textarea");

/** Whether the menu bar has an item of its own for the command `id`: its
 *  key runs as a click on that item does. */
const inMenuBar = (id: string) => MENU_ITEMS.some((item) => item.id === id);

/**
 * The window's keys, in the order they are asked: precedence is this
 * list. Every one runs a command of the command table (commands.json) by
 * its name; none is written here. `ctx` is read as a key runs one.
 */
export function windowBindings(
  ctx: () => WindowKeyContext,
  platform: MenuPlatform = MENU_PLATFORM,
  pageHasMenuKeys = !hasNativeMenuBar,
): KeyBinding[] {
  // A native menu bar (a Mac's) answers the menu's keys itself.
  const menu = pageHasMenuKeys ? menuKeys(platform) : [];
  return [
    // With the islands' numbers up, ⌘1–⌘6 goes to an island, from a text
    // field too (the AI's): never a heading.
    {
      test: (press) => /^mod\+[1-6]$/.test(press.combo) && islandNumbersShown(),
      run: (press) => pickIsland(Number(press.combo.slice(-1))),
    },
    // The keys no native bar carries: New File's second, F6 (the keyboard's
    // way out of the editor, where Tab indents), a PC's F11.
    ...pageKeys(platform).map((key): KeyBinding => ({
      test: (press) => press.combo === key.combo,
      run: () =>
        inMenuBar(key.id)
          ? runMenuAction({ native: key.id as NativeMenuId })
          : runAppCommand(key.id),
    })),
    // The menu's keys, before an editor; those it answers itself, after.
    ...menu.map((key): KeyBinding => ({
      name: `menu:${key.id}`,
      test: (press) => press.combo === key.combo,
      run: () => runMenuAction({ native: key.id }),
      afterPage: key.editor,
      always: key.always,
    })),
    // A Mac's own tab keys (⌘⇧], ⌘⌥→), by the key pressed. Before the
    // editor, whose Tab ignores Ctrl and would indent a block.
    {
      test: (press) => macTabStep(press.event, modIsMeta()) !== null,
      run: (press) =>
        runAppCommand(
          macTabStep(press.event, modIsMeta()) === 1
            ? "next-tab"
            : "previous-tab",
        ),
    },
    // The keys Settings › Shortcuts gives a command. One that acts on the
    // document is never a field's typed in.
    ...COMMANDS.filter((command) => command.setting).map(
      (command): KeyBinding => ({
        test: (press) =>
          press.combo === ctx().settings.shortcuts[command.setting!] &&
          canRunHere(command.id) &&
          !(command.document && inTextField(press)),
        run: () => runAppCommand(command.id),
      }),
    ),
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
export function useGlobalShortcuts(): void {
  const { settings } = useSettings();
  // Read when a key runs one: the bindings are made once.
  const now = useLatest({ settings });
  useEffect(() => {
    const ctx = (): WindowKeyContext => now.current;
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
