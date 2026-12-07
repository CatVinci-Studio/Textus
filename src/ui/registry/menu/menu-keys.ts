import {
  MENU_TABLE,
  isMenu,
  type TableItem,
  type TableNode,
} from "./menu-table";
import { leftOutOfMenu, type NativeMenuId } from "./app-menu-model";

/**
 * The menu bar's fixed keys (menu.json), as the page answers them where no
 * native menu bar does (Windows, Linux, an iPad's keyboard): the one table
 * the native bar and the page both read, so a key and its item can't drift
 * apart. A Mac's native bar answers them itself. Settings' rebindable keys
 * are the window's own bindings (useGlobalShortcuts.ts).
 */

export type MenuPlatform = "mac" | "windows" | "linux";

export interface MenuKey {
  /** As the page reads it (comboFromEvent). */
  combo: string;
  id: NativeMenuId;
  /** The document's editor answers it first (menu-table.ts). */
  editor: boolean;
  /** Answers behind a dialog too (Quit), as a Mac's bar has it. */
  always: boolean;
}

function items(nodes: readonly TableNode[]): TableItem[] {
  return nodes.flatMap((node): TableItem[] =>
    typeof node !== "object" || "sep" in node || "section" in node
      ? []
      : isMenu(node)
        ? items(node.items)
        : [node],
  );
}

/** A table key as the page reads it: Ctrl is `mod` where `mod` is Ctrl. */
export function pageCombo(keys: string, platform: MenuPlatform): string {
  if (platform === "mac") return keys;
  return keys
    .split("+")
    .map((part) => (part === "ctrl" ? "mod" : part))
    .join("+");
}

/** The items with a fixed key on `platform`, by key. Muda's own items
 *  (Cut, Copy, Paste) are the webview's there and have no id. */
export function menuKeys(platform: MenuPlatform): MenuKey[] {
  return MENU_TABLE.bar
    .flatMap((menu) => items(menu.items))
    .filter(
      (item) =>
        item.id &&
        item.keys &&
        !item.keysOff?.includes(platform) &&
        (!item.on || item.on.includes(platform)) &&
        !leftOutOfMenu(item.id),
    )
    .flatMap((item) =>
      [item.keys!, ...(item.alsoKeys ?? [])].map((keys) => ({
        combo: pageCombo(keys, platform),
        id: item.id as NativeMenuId,
        editor: !!item.editor,
        always: !!item.always,
      })),
    );
}
