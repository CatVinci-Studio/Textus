import { commandName, commandOf } from "../platform/commands/command-table";
import type { Strings } from "../platform/i18n/strings";
import type { Shortcuts } from "../platform/prefs/SettingsContext";
import { formatCombo } from "../platform/utils/shortcuts";
import type { ContextMenuItem } from "../ui/controls/ContextMenu";
import type { ViewModeChoice } from "../ui/registry/menu/command-state";

/** View › Mode's four, in its order, each by its command. */
const VIEW_MODES: readonly { mode: ViewModeChoice; command: string }[] = [
  { mode: "default", command: "view-mode-default" },
  { mode: "source", command: "toggle-source-mode" },
  { mode: "split", command: "toggle-split-view" },
  { mode: "read-only", command: "toggle-read-only" },
];

/** The four as a menu's rows, `now` ticked. Choosing it again changes
 *  nothing, where its key and View's item go back to the default. */
export function viewModeItems(
  t: Strings,
  now: ViewModeChoice,
  choose: (mode: ViewModeChoice, command: string) => void,
  /** Their keys beside them; left out on a phone. */
  shortcuts?: Shortcuts,
): ContextMenuItem[] {
  return VIEW_MODES.map(({ mode, command }) => {
    const setting = commandOf(command)?.setting;
    const keys = setting && shortcuts?.[setting];
    return {
      label: commandName(t, command),
      checked: mode === now,
      ...(keys ? { accel: formatCombo(keys) } : {}),
      onSelect: () => {
        if (mode !== now) choose(mode, command);
      },
    };
  });
}
