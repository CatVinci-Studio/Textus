import { currentStrings } from "../platform/i18n/current";
import type { Strings } from "../platform/i18n/strings";
import { loadSettings } from "../platform/prefs/settings-store";
import {
  showQuickPick,
  type QuickPickItem,
} from "../ui/controls/quick-pick-queue";
import {
  appCommands,
  commands,
  commandShortcut,
  runAppCommand,
  runCommand,
} from "../ui/registry/commands";
import { commandOf } from "../platform/commands/command-table";
import { runMenuAction } from "./menu/app-menu-actions";
import {
  buildAppMenu,
  NO_RECENTS,
  type MenuAction,
  type MenuNode,
} from "../ui/registry/menu/app-menu-model";

/**
 * The command palette: every command of the registry, found by typing. A
 * menu's item is listed with its path, read from the menu model; the rest
 * (the app's with no menu item, a plugin's) follow, so nothing is listed
 * twice.
 */
export interface PaletteEntry {
  label: string;
  /** Where else it is: "File", "Format › Heading". */
  where?: string;
  keys?: string;
  /** A menu item's action, one of the app's commands no menu shows, or a
   *  command added from outside (a plugin's). */
  run: { menu: MenuAction } | { app: string } | { command: string };
}

/** A command of the registry, as the palette lists one. */
interface Listed {
  id: string;
  title: string;
  shortcut?: string;
  /** One of the app's own. */
  app?: true;
}

/** The menu's items that do something now, each with its path, then the
 *  commands no menu item runs. Recent files and the palette are left out. */
export function paletteEntries(
  menu: MenuNode[],
  registered: readonly Listed[],
): PaletteEntry[] {
  const out: PaletteEntry[] = [];
  // What the menu has an item for, off or not: never listed again.
  const inMenu = new Set<string>();
  const walk = (nodes: MenuNode[], path: string[]) => {
    for (const node of nodes) {
      if (node === "separator") continue;
      if (node.action)
        inMenu.add(
          "local" in node.action
            ? node.action.local
            : node.action.native.replace(/^plugin-command:/, ""),
        );
      if (node.disabled) continue;
      if (node.submenu) walk(node.submenu, [...path, node.label]);
      else if (node.action && !skipped(node.action))
        out.push({
          label: node.label,
          where: path.join(" › ") || undefined,
          keys: node.accel,
          run: { menu: node.action },
        });
    }
  };
  walk(menu, []);
  for (const c of registered)
    if (!inMenu.has(c.id))
      out.push({
        label: c.title,
        keys: c.shortcut,
        run: c.app ? { app: c.id } : { command: c.id },
      });
  return out;
}

/** A recent file or folder, a theme (the palette's own "Editor theme…"
 *  lists them), or the palette itself. */
function skipped(action: MenuAction): boolean {
  return (
    "native" in action &&
    (/^(recent(-folder)?|theme):/.test(action.native) ||
      action.native === "command-palette")
  );
}

/** The palette's entries as the app is now (also `textus commands`). */
export function paletteNow(t: Strings = currentStrings()): PaletteEntry[] {
  const { shortcuts, commandShortcuts } = loadSettings();
  const listed = (c: { palette?: false; enabled?: () => boolean }) =>
    c.palette !== false && c.enabled?.() !== false;
  return paletteEntries(buildAppMenu(t, shortcuts, NO_RECENTS), [
    ...appCommands()
      .filter(listed)
      .map((c): Listed => {
        const { setting, keys } = commandOf(c.id) ?? {};
        return {
          id: c.id,
          title: c.title(t),
          shortcut: (setting ? shortcuts[setting] : keys) || undefined,
          app: true,
        };
      }),
    ...commands()
      .filter(listed)
      .map((c) => ({
        id: c.id,
        title: c.title(t),
        shortcut: commandShortcut(c, commandShortcuts) || undefined,
      })),
  ]);
}

/** Opens the palette; the entry picked runs. */
export async function openCommandPalette(): Promise<void> {
  await pickWithCommands([], "");
}

/**
 * The palette with a plugin's own items first (Vim's Ex commands), for
 * textus.ui.pick's `commands`: one of those resolves its value, an entry of
 * the palette runs and resolves null, and Enter on text that matches nothing
 * resolves { typed: text }.
 */
export async function pickWithCommands(
  own: QuickPickItem[],
  query: string,
  placeholder?: string,
): Promise<unknown> {
  const t = currentStrings();
  const entries = paletteNow(t);
  const items: QuickPickItem[] = [
    ...own.map((item) => ({ ...item, value: { own: item } })),
    ...entries.map((entry, i) => ({
      label: entry.label,
      description: entry.where,
      keys: entry.keys,
      value: { entry: i },
    })),
  ];
  const picked = (await showQuickPick(
    items,
    placeholder ?? t.commandPalettePlaceholder,
    { query, typed: own.length > 0 || query !== "" },
  )) as { own: QuickPickItem } | { entry: number } | { typed: string } | null;
  if (!picked) return null;
  if ("typed" in picked) return picked;
  if ("own" in picked)
    return picked.own.value === undefined ? picked.own.label : picked.own.value;
  runEntry(entries[picked.entry]);
  return null;
}

/** Runs a palette entry: its command, or its menu item as a click on it. */
export function runEntry({ run }: PaletteEntry): void {
  if ("app" in run) runAppCommand(run.app);
  else if ("command" in run) runCommand(run.command);
  else runMenuAction(run.menu);
}
