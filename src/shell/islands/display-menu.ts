import type { Strings } from "../../platform/i18n/strings";
import type { Settings } from "../../platform/prefs/SettingsContext";
import { BUILTIN_CONTENT_THEMES } from "../../platform/prefs/builtin-themes";
import { rowOf } from "../../platform/prefs/settings-table";
import type { ContextMenuGroup } from "../../ui/controls/ContextMenu";

/** A setting as a submenu: its row's name, its choices, the one it holds
 *  ticked. Read from the settings table, so it is the very setting its row
 *  in Settings changes. */
function settingMenu(
  key: keyof Settings,
  settings: Settings,
  set: (patch: Partial<Settings>) => void,
  t: Strings,
): ContextMenuGroup[] {
  const row = rowOf(key);
  if (!row?.title || !row.choices) return [];
  return [
    {
      label: t[row.title],
      items: row.choices.map((choice) => ({
        label: choice.label ? t[choice.label] : (choice.text ?? ""),
        checked: settings[key] === choice.value,
        // cast: the value is one of the key's own choices.
        onSelect: () => set({ [key]: choice.value } as Partial<Settings>),
      })),
    },
  ];
}

/** How the document reads, changed where it is read: its text size, the
 *  column's width, light or dark, and the theme. */
export function displayMenu(
  settings: Settings,
  set: (patch: Partial<Settings>) => void,
  t: Strings,
): ContextMenuGroup[] {
  const themes = [
    ...BUILTIN_CONTENT_THEMES.map((theme) => ({
      id: theme.id as string,
      name: t[theme.nameKey],
    })),
    ...settings.userThemes,
  ];
  return [
    ...settingMenu("docTextSize", settings, set, t),
    ...settingMenu("contentWidth", settings, set, t),
    ...settingMenu("theme", settings, set, t),
    {
      label: t.contentThemeLabel,
      items: themes.map((theme) => ({
        label: theme.name,
        checked: settings.themeId === theme.id,
        onSelect: () => set({ themeId: theme.id }),
      })),
    },
  ];
}
