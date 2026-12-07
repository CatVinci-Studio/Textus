import {
  classicLookChange,
  isClassicLook,
} from "../../../platform/prefs/classic-look";
import { Select } from "../../../ui/controls/Select";
import { useFileIconThemes } from "../../plugins/contributions/file-icon-themes";
import type { SettingsPageProps } from "../pages/types";
import { SettingRow, ToggleRow } from "./controls";

/** The file icon themes plugins give. One whose plugin is off shows as
 *  Default, but stays chosen for when it is back. */
export function FileIconThemeRow({
  t,
  settings,
  setSettings,
}: SettingsPageProps) {
  const themes = useFileIconThemes();
  const chosen = themes.some((x) => x.id === settings.fileIconTheme)
    ? settings.fileIconTheme
    : "";
  return (
    <SettingRow label={t.fileIconThemeLabel}>
      <Select
        className="settings-select"
        aria-label={t.fileIconThemeLabel}
        value={chosen}
        onChange={(e) => setSettings({ fileIconTheme: e.target.value })}
      >
        <option value="">{t.fileIconThemeDefault}</option>
        {themes.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </Select>
    </SettingRow>
  );
}

/** The look from before 1.4: the layout, the rail, the title row and the
 *  frame behind one switch, on while they are that look's. */
export function ClassicLookRow({
  t,
  settings,
  setSettings,
}: SettingsPageProps) {
  return (
    <ToggleRow
      label={t.classicLookLabel}
      checked={isClassicLook(settings)}
      onChange={(on) => setSettings(classicLookChange(on, settings))}
    />
  );
}
