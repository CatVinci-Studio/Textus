import TABLE from "./commands.json";
import type { ShortcutAction } from "../prefs/shortcut-defaults";
import type { StringKey, Strings } from "../i18n/strings";
import { fill } from "../i18n/fill";

/**
 * The app's commands as data (commands.json): each action once - its id,
 * its name, its key (fixed, or the default of the one Settings › Shortcuts
 * rebinds) and where the page may answer it. `bar` is the menu bar, read
 * by Rust's native bar (menu/table.rs) and by the app-drawn menu, its
 * items the commands a menu shows; `commands` the ones no menu does. What
 * each does is the window's (shell/commands/runners.ts), by the same id.
 */

/** Where the app-drawn menu differs from the native bar. */
interface DrawnOverride {
  label?: StringKey;
  keys?: string;
  /** Moved out of a menu the app-drawn bar lacks: the end of File, or after
   *  the menus (Settings…, Exit). */
  in?: "file" | "end";
  check?: boolean;
}

export interface TableItem {
  id?: string;
  /** One of the OS's own items (Cut, Hide, Minimize…), run in place where
   *  the menu is drawn. */
  predefined?: string;
  label: StringKey;
  /** Added to the label ("…"). */
  suffix?: string;
  en: string;
  keys?: string;
  /** Other spellings of the key, as a keyboard reports it (+ for =). */
  alsoKeys?: string[];
  /** The document's editor answers the key itself where it has the keys:
   *  the item runs only for a key nothing on the page took. */
  editor?: boolean;
  /** Stays on while a dialog has the keys (a Mac's bar; menu/scope.rs). */
  always?: boolean;
  keysOff?: string[];
  /** Only on these platforms' native bars. */
  on?: string[];
  macOwn?: boolean;
  /** Settings › Shortcuts' action whose key it shows: the name its key is
   *  stored under. */
  setting?: ShortcutAction;
  /** The key a `setting` starts with ("ctrl" is Ctrl on a Mac too, and
   *  `mod` elsewhere, as pageCombo reads it). None: unbound. */
  defaultKeys?: string;
  /** What fills the label's {placeholders} ("Heading {n}"). */
  labelArgs?: Record<string, string>;
  /** Acts on the document: its key does nothing in a field typed in. */
  document?: boolean;
  /** Keys the page answers on every platform, a Mac's too: no native bar
   *  carries them (New File's second key, F6). */
  pageKeys?: string[];
  pageKeysOff?: string[];
  /** The backend's to do (windows, quitting): run through it. */
  backend?: boolean;
  /** False: left out of the command palette (a key's own, or a second
   *  way to something listed). */
  palette?: false;
  check?: boolean;
  orOpen?: boolean;
  drawn?: DrawnOverride;
}

export interface TableMenu {
  menu: string;
  label?: StringKey;
  en: string;
  /** False: the native bar only (the app menu, Window). */
  drawn?: boolean;
  items: TableNode[];
}

export type TableSection =
  "recent" | "pandoc" | "headings" | "plugins" | "themes";

export type TableNode =
  | "-"
  | { sep: true; on: string[] }
  | { section: TableSection }
  | TableMenu
  | TableItem;

/** A command no menu shows: reached by its key, the palette, a button. */
export type Command = Omit<TableItem, "en" | "predefined" | "drawn"> & {
  id: string;
};

interface Table {
  bar: TableMenu[];
  commands: Command[];
  texts: { key: string; label: StringKey; en: string }[];
}

// cast: JSON strings; commands-en.test checks each label is a StringKey.
export const MENU_TABLE = TABLE as unknown as Table;

export const isMenu = (node: TableNode): node is TableMenu =>
  typeof node === "object" && "menu" in node;
export const isSection = (node: TableNode): node is { section: TableSection } =>
  typeof node === "object" && "section" in node;
export const isSeparator = (node: TableNode): boolean =>
  node === "-" || (typeof node === "object" && "sep" in node);

/** The key Rust looks a label up by: the id, or "predefined:<name>". */
export function labelKey(item: TableItem): string {
  return item.id ?? `predefined:${item.predefined}`;
}

/** A label of the table in the UI's language (menu labels are no plurals). */
export function menuText(t: Strings, key: StringKey): string {
  return t[key] as string;
}

/** Every item of the bar, menus opened out. */
function barItems(nodes: readonly TableNode[]): TableItem[] {
  return nodes.flatMap((node): TableItem[] =>
    typeof node !== "object" || "sep" in node || "section" in node
      ? []
      : isMenu(node)
        ? barItems(node.items)
        : [node],
  );
}

/** The menu bar's items, whatever menu they are in. */
export const MENU_ITEMS: readonly TableItem[] = MENU_TABLE.bar.flatMap((menu) =>
  barItems(menu.items),
);

/** The OS's own items the page can run itself, where the menu is drawn:
 *  commands by the name they are predefined under. Hide, Minimize and the
 *  like are the native bar's alone. */
const PAGE_RUNS = [
  "undo",
  "redo",
  "cut",
  "copy",
  "paste",
  "select-all",
  "fullscreen",
];

/** Every command: the bar's (the OS's own only where the page can run
 *  them), then the ones no menu shows. */
export const COMMANDS: readonly Command[] = [
  ...MENU_ITEMS.flatMap((item): Command[] => {
    const id =
      item.id ??
      (PAGE_RUNS.includes(item.predefined ?? "") ? item.predefined : undefined);
    return id ? [{ ...item, id }] : [];
  }),
  ...MENU_TABLE.commands,
];

/** The command with this id, if the table has it. */
export function commandOf(id: string): Command | undefined {
  return COMMANDS.find((command) => command.id === id);
}

/** The family a command id is of ("insert-block:" of "insert-block:h1"),
 *  or none. */
export function familyOf(id: string): string | undefined {
  const at = id.indexOf(":");
  return at < 0 ? undefined : id.slice(0, at + 1);
}

/** Whether the command `id` acts on the document: marked so in the table,
 *  or of a family whose commands are. */
export function actsOnDocument(id: string): boolean {
  const family = familyOf(id) ?? id;
  return COMMANDS.some(
    (command) =>
      command.document && (familyOf(command.id) ?? command.id) === family,
  );
}

/** A command's name, as its menu item or its row in Settings shows it. */
export function commandLabel(t: Strings, command: Command): string {
  const text = menuText(t, command.label);
  return command.labelArgs ? fill(text, command.labelArgs) : text;
}

/** The name of the command `id`, for a right-click menu's item that does
 *  to one thing (this tab, this field) what the command does to the one in
 *  front: one name for both. */
export function commandName(t: Strings, id: string): string {
  const command = commandOf(id);
  if (!command) throw new Error(`No command "${id}" in the table.`);
  return commandLabel(t, command);
}

export type MenuPlatform = "mac" | "windows" | "linux";

/** A table key as the page reads it: Ctrl is `mod` where `mod` is Ctrl. */
export function pageCombo(keys: string, platform: MenuPlatform): string {
  if (platform === "mac") return keys;
  return keys
    .split("+")
    .map((part) => (part === "ctrl" ? "mod" : part))
    .join("+");
}

/** The keys Settings › Shortcuts starts from: each rebindable command's
 *  default, "" for one with none. */
export function tableShortcuts(mac: boolean): Record<ShortcutAction, string> {
  return Object.fromEntries(
    COMMANDS.filter((command) => command.setting).map((command) => [
      command.setting,
      pageCombo(command.defaultKeys ?? "", mac ? "mac" : "windows"),
    ]),
    // cast: shortcut-defaults.test holds that every ShortcutAction is some
    // command's setting.
  ) as Record<ShortcutAction, string>;
}
