import type { Strings } from "../../platform/i18n/strings";

/**
 * The one place commands are registered: an id, its name, what it does, and
 * optionally a shortcut. The app's own (the command table's, marked `app`)
 * and those other code adds (a plugin's) are kept apart by that mark: a
 * plugin lists and runs only the second kind, as it always has.
 */
interface CommandDef {
  /** Namespaced by its owner: "example.word-count". */
  id: string;
  title: (t: Strings) => string;
  /** Run from a shortcut or a menu with no arguments; a plugin's
   *  executeCommand may pass some. */
  run: (...args: unknown[]) => void;
  /** A combo as Settings writes them ("mod+shift+k"), or none. */
  shortcut?: string;
  /** Whether it can run now; left out, always. */
  enabled?: () => boolean;
  /** False for one that needs arguments: the palette leaves it out. */
  palette?: false;
  /** One of the app's own, from the command table (commands.json). */
  app?: true;
  /** Its id is the start of a family's ("recent:"): run with the rest of
   *  the id asked for as its argument. */
  family?: true;
}

const registered: CommandDef[] = [];

/** Adds a command; the returned function takes it away again. An id
 *  already taken is refused. */
export function registerCommand(command: CommandDef): () => void {
  if (registered.some((c) => c.id === command.id && !c.app === !command.app))
    throw new Error(`A command "${command.id}" is already registered.`);
  registered.push(command);
  return () => {
    const at = registered.indexOf(command);
    if (at >= 0) registered.splice(at, 1);
  };
}

/** Every command added from outside the table, in the order they were. */
export function commands(): readonly CommandDef[] {
  return registered.filter((c) => !c.app);
}

/** The app's own commands, in the table's order; a family's is left out. */
export function appCommands(): readonly CommandDef[] {
  return registered.filter((c) => c.app && !c.family);
}

/** Runs the added command with this id, if it is there and can run now;
 *  whether it ran. */
export function runCommand(id: string, args: unknown[] = []): boolean {
  const command = registered.find((c) => !c.app && c.id === id);
  if (!command || command.enabled?.() === false) return false;
  command.run(...args);
  return true;
}

/** Runs one of the app's own commands by its name in the table, or by a
 *  family's name ("recent:<path>"); whether it ran. */
export function runAppCommand(id: string): boolean {
  const own = registered.filter((c) => c.app);
  const exact = own.find((c) => !c.family && c.id === id);
  const family = exact
    ? undefined
    : own.find((c) => c.family && id.startsWith(c.id));
  const command = exact ?? family;
  if (!command || command.enabled?.() === false) return false;
  if (family) family.run(id.slice(family.id.length));
  else command.run();
  return true;
}

/** A command's key: the user's override ("" for none), else its own. */
export function commandShortcut(
  command: CommandDef,
  overrides: Record<string, string>,
): string | undefined {
  return overrides[command.id] ?? command.shortcut;
}

/** The command a combo runs, if one has it and can run now. */
export function commandForCombo(
  combo: string,
  overrides: Record<string, string> = {},
): CommandDef | undefined {
  return registered.find(
    (c) =>
      !c.app &&
      commandShortcut(c, overrides) === combo &&
      c.enabled?.() !== false,
  );
}
