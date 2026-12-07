import { COMMANDS, commandLabel } from "../commands/command-table";
import type { Strings } from "../i18n/strings";
import type {
  HeadingAction,
  ShortcutAction,
  Shortcuts,
} from "./SettingsContext";
import type { FixedShortcutGroup } from "../../ui/registry/fixed-shortcuts";
import { isMacSystemCombo } from "../utils/system-keys";

/** A menu item's name as an action's: without the "…" of one that asks
 *  for more. The shortcuts use the menu's names, so the two never differ. */
const plain = (label: string) => label.replace(/…$/, "");

/** Every action's name: its row in Settings, a conflict's message. Each is
 *  its command's in the command table (commands.json). */
export function actionLabels(t: Strings): Record<ShortcutAction, string> {
  return Object.fromEntries(
    COMMANDS.filter((command) => command.setting).map((command) => [
      command.setting,
      plain(commandLabel(t, command)),
    ]),
    // cast: shortcut-defaults.test holds that every ShortcutAction is some
    // command's setting.
  ) as Record<ShortcutAction, string>;
}

/** The heading shortcuts' names: the Format menu's own, and Paragraph. */
export function headingLabels(t: Strings): Record<HeadingAction, string> {
  return Object.fromEntries(
    COMMANDS.filter(
      (command) => command.setting && command.id.startsWith("insert-block:"),
    ).map((command) => [command.setting, commandLabel(t, command)]),
    // cast: command-table.test holds that the block commands with a key of
    // their own are Heading 1-6 and Paragraph.
  ) as Record<HeadingAction, string>;
}

interface KeyOwners {
  t: Strings;
  /** The fixed shortcuts, the editor's own keys among them. */
  fixed: FixedShortcutGroup[];
  shortcuts: Shortcuts;
  /** Apple's keyboard: the system's keys come first. */
  mac: boolean;
  /** The action whose key this is, which doesn't own it against itself. */
  self?: ShortcutAction;
  /** Commands' keys now, by name. */
  others?: { label: string; combo: string }[];
}

/** Who has `combo` already, by name: a fixed or editor key, the system, an
 *  app action or another command. One check for Settings and for plugins. */
export function keyOwner(combo: string, owners: KeyOwners): string | undefined {
  const { t, fixed, shortcuts, mac, self, others = [] } = owners;
  const labels = actionLabels(t);
  return (
    fixed
      .flatMap((group) => group.items)
      .find((item) => item.combos.includes(combo))?.label ??
    (mac && isMacSystemCombo(combo) ? "macOS" : undefined) ??
    (Object.keys(shortcuts) as ShortcutAction[])
      .filter((action) => action !== self && shortcuts[action] === combo)
      .map((action) => labels[action])[0] ??
    others.find((other) => other.combo === combo)?.label
  );
}
