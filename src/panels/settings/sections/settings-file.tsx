import { useState } from "react";
import type { Strings } from "../../../platform/i18n/strings";
import { fs, storage, themes } from "../../../platform/ipc";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import {
  settingsFileText,
  settingsFromFile,
  type ThemeCss,
} from "../../../platform/prefs/settings-file";
import type { UserThemeMeta } from "../../../platform/prefs/settings-values";
import { showChoice, showConfirm } from "../../../ui/controls/app-dialog";
import { explainError } from "../../../platform/utils/error-explain";
import { SettingRow } from "./controls";

/** The CSS of the imported themes, to travel with the settings. */
async function themeCss(list: UserThemeMeta[]): Promise<ThemeCss> {
  const found: ThemeCss = {};
  for (const theme of list) {
    const light = await themes.loadThemeCss(theme.id, "light");
    if (light === null) continue;
    const dark = theme.hasDark
      ? await themes.loadThemeCss(theme.id, "dark")
      : null;
    found[theme.id] = dark === null ? { light } : { light, dark };
  }
  return found;
}

/** Settings › Privacy's export and import of the settings, AI records too. */
export function SettingsFileSection({ t }: { t: Strings }) {
  const { settings, setSettings } = useSettings();
  const [error, setError] = useState<string | null>(null);

  async function exportFile() {
    setError(null);
    // Esc or a click outside: no export at all, not "settings only".
    const choice = await showChoice(t.settingsFileWithAi, {
      okLabel: t.settingsFileWithAiYes,
      altLabel: t.settingsFileSettingsOnly,
      cancelLabel: t.cancel,
    });
    if (choice === null) return;
    const withAi = choice === "ok";
    const path = await fs.saveSettingsFileDialog("Textus Settings.json");
    if (!path) return;
    try {
      const text = settingsFileText(
        settings,
        await themeCss(settings.userThemes),
        withAi ? await storage.aiRecordsExport() : null,
      );
      await fs.writeTextFile(path, text);
    } catch (err) {
      setError(explainError(err, t));
    }
  }

  async function importFile() {
    setError(null);
    const path = await fs.openSettingsFileDialog();
    if (!path) return;
    try {
      const imported = settingsFromFile(await fs.readTextFile(path), settings);
      if (!imported) {
        setError(t.settingsFileNotSettings);
        return;
      }
      const confirm = imported.ai
        ? `${t.settingsFileImportConfirm} ${t.settingsFileImportAi}`
        : t.settingsFileImportConfirm;
      const ok = await showConfirm(confirm, {
        okLabel: t.settingsFileImportReplace,
        cancelLabel: t.cancel,
      });
      if (!ok) return;
      for (const [id, css] of Object.entries(imported.themes)) {
        await themes.saveThemeCss(id, "light", css.light);
        if (css.dark !== undefined)
          await themes.saveThemeCss(id, "dark", css.dark);
      }
      if (imported.ai) await storage.aiRecordsImport(imported.ai);
      setSettings(imported.settings);
    } catch (err) {
      setError(explainError(err, t));
    }
  }

  return (
    <SettingRow label={t.settingsFileSummary} error={error}>
      <button
        className="tx-button text-button settings-inline-button"
        onClick={() => void exportFile()}
      >
        {t.settingsFileExport}
      </button>
      <button
        className="tx-button text-button settings-inline-button"
        onClick={() => void importFile()}
      >
        {t.settingsFileImport}
      </button>
    </SettingRow>
  );
}
