// Every action is listed once. The menu bar, shortcuts, context menus,
// toolbar buttons and plugin commands are views of this table.
//
// A draft, fixed in step 4.

export interface Command {
  id: string;
  /** The key of its title in the locale files. */
  title: string;
  /** "Mod+S": Mod is Command on Apple systems, Control elsewhere. */
  shortcut?: string;
  /** Where it sits in the menu bar: "file", "edit", "view", "format". */
  menu?: string;
  enabled?(): boolean;
  run(): void | Promise<void>;
}

export const commands: Command[] = [];
