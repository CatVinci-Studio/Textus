import {
  COMMANDS,
  MENU_ITEMS,
  pageCombo,
  type MenuPlatform,
} from "../../../platform/commands/command-table";
import type { NativeMenuId } from "./app-menu-model";
import { leftOutOfMenu } from "./command-state";

/**
 * The menu bar's fixed keys (commands.json), as the page answers them where no
 * native menu bar does (Windows, Linux, an iPad's keyboard): the one table
 * the native bar and the page both read, so a key and its item can't drift
 * apart. A Mac's native bar answers them itself. Settings' rebindable keys
 * are the window's own bindings (useGlobalShortcuts.ts).
 */

export interface MenuKey {
  /** As the page reads it (comboFromEvent). */
  combo: string;
  id: NativeMenuId;
  /** The document's editor answers it first (command-table.ts). */
  editor: boolean;
  /** Answers behind a dialog too (Quit), as a Mac's bar has it. */
  always: boolean;
}

/** The items with a fixed key on `platform`, by key. Muda's own items
 *  (Cut, Copy, Paste) are the webview's there and have no id. */
export function menuKeys(platform: MenuPlatform): MenuKey[] {
  return MENU_ITEMS.filter(
    (item) =>
      item.id &&
      item.keys &&
      !item.keysOff?.includes(platform) &&
      (!item.on || item.on.includes(platform)) &&
      !leftOutOfMenu(item.id),
  ).flatMap((item) =>
    [item.keys!, ...(item.alsoKeys ?? [])].map((keys) => ({
      combo: pageCombo(keys, platform),
      id: item.id as NativeMenuId,
      editor: !!item.editor,
      always: !!item.always,
    })),
  );
}

/** The keys the page answers itself on `platform`, a Mac too: no native
 *  bar carries them (New File's second key, F6, a PC's F11). */
export function pageKeys(
  platform: MenuPlatform,
): { combo: string; id: string }[] {
  return COMMANDS.filter(
    (command) =>
      command.pageKeys &&
      !command.pageKeysOff?.includes(platform) &&
      !leftOutOfMenu(command.id),
  ).flatMap((command) =>
    command.pageKeys!.map((keys) => ({
      combo: pageCombo(keys, platform),
      id: command.id,
    })),
  );
}
