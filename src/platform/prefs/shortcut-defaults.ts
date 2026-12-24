import { modIsMeta } from "../os";
import { isRecord } from "./settings-sync";
import { tableShortcuts } from "../commands/command-table";

/** The keyboard shortcuts Settings can rebind: their actions, the defaults
 *  per platform, and older saved shortcuts brought up to date. */

/// Keyboard-triggerable actions, each a normalized combo string ("" means
/// unbound).
export type ShortcutAction =
  | "triggerCompletion"
  | "triggerGrammarCheck"
  | "toggleFloatingChat"
  | "toggleTextusAi"
  | "toggleSidebar"
  | "toggleAgentPanel"
  | "toggleSplitView"
  | "toggleZenMode"
  | "splitEditor"
  | "commandPalette"
  | "toggleSourceMode"
  | "toggleTypewriterMode"
  | "toggleReadOnly"
  | "toggleAppearance"
  | "findReplace"
  | "searchFiles"
  | "showFiles"
  | "showOutline"
  | "nextTab"
  | "previousTab"
  | HeadingAction;

/// The Format menu's block levels as shortcuts: Heading 1-6, and back to
/// body text.
export type HeadingAction =
  | "setHeading1"
  | "setHeading2"
  | "setHeading3"
  | "setHeading4"
  | "setHeading5"
  | "setHeading6"
  | "setParagraph";

export type Shortcuts = Record<ShortcutAction, string>;

/** The shortcuts a new installation starts with, on this platform: each
 *  rebindable command's default key in the command table. The tab keys are
 *  Ctrl on a Mac too ("ctrl", not "mod"). Paragraph has none, as Ctrl/Cmd+0
 *  is Actual Size; nor have the sidebar's tabs, whose keys the user picks
 *  (#687). */
export function defaultShortcuts(mac = modIsMeta()): Shortcuts {
  return tableShortcuts(mac);
}

export const DEFAULT_SHORTCUTS: Shortcuts = defaultShortcuts();

/** Stored shortcuts -> the bindings in force. A stored combo or "" is the
 *  user's choice; a missing one takes its default unless another stored
 *  action, or a plugin's command (`commandKeys`), already has that key. */
export function storedShortcuts(
  stored: unknown,
  commandKeys: Record<string, string> = {},
  defaults: Shortcuts = DEFAULT_SHORTCUTS,
): Shortcuts {
  const saved = (isRecord(stored) ? stored : {}) as Partial<Shortcuts>;
  const taken = new Set(
    [...Object.values(saved), ...Object.values(commandKeys)].filter(Boolean),
  );
  // Spread, to keep the actions of a newer build this one doesn't know.
  const result = { ...defaults, ...saved } as Shortcuts;
  for (const action of Object.keys(defaults) as ShortcutAction[]) {
    if (typeof saved[action] !== "string")
      result[action] = taken.has(defaults[action]) ? "" : defaults[action];
  }
  return result;
}
