import { fill } from "../../../platform/i18n/fill";
import { APP_NAME } from "../../../platform/i18n/strings";
import { commandShortcut, commands } from "../../../shell/registry/commands";
import { fixedShortcutGroups } from "../../../shell/registry/fixed-shortcuts";
import { keyOwner } from "../../../platform/prefs/key-owner";
import { defaultShortcuts } from "../../../platform/prefs/SettingsContext";
import { platformName } from "../../../platform/window-chrome";
import { modIsMeta } from "../../../platform/os";
import {
  formatCombo,
  isReservedCombo,
} from "../../../platform/utils/shortcuts";
import { keepInList, uiList } from "../../../platform/storage/ui-state";
import { showNotice } from "../../../ui/controls/notices";
import { logPluginMessage } from "../store/plugin-log";
import { windowInfo } from "../store/plugin-records";

/** Told this session, where the UI state isn't kept (a browser). */
const told = new Set<string>();

/** A plugin command's key from its manifest, unless the app, the editor, the
 *  system or a plugin turned on earlier has it: then the command is left
 *  without a key, and the user told once per plugin and key. A key the user
 *  set in Settings is theirs and always kept. */
export function pluginKey(
  plugin: { id: string; name: string },
  command: { id: string; title: string },
  key: string | undefined,
): string | undefined {
  if (!key) return undefined;
  const info = windowInfo();
  const { shortcuts, overrides } = info.keys?.() ?? {
    shortcuts: defaultShortcuts(),
    overrides: {},
  };
  if (command.id in overrides) return key;
  const t = info.strings();
  const owner =
    keyOwner(key, {
      t,
      fixed: fixedShortcutGroups(t, platformName()),
      shortcuts,
      mac: modIsMeta(),
      others: commands().map((c) => ({
        label: c.title(t),
        combo: commandShortcut(c, overrides) ?? "",
      })),
    }) ?? (isReservedCombo(key) ? APP_NAME : undefined);
  if (!owner) return key;
  logPluginMessage(plugin.id, "warn", `${key} is ${owner}'s: not bound.`);
  const pair = `${plugin.id} ${key}`;
  if (!told.has(pair) && !uiList("pluginKeysTold").includes(pair)) {
    told.add(pair);
    keepInList("pluginKeysTold", pair, true);
    showNotice(
      fill(t.pluginKeyTaken, {
        name: plugin.name,
        key: formatCombo(key),
        owner,
        command: command.title,
      }),
      { tone: "warning" },
    );
  }
  return undefined;
}
