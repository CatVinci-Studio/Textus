import type { SettingsPageProps } from "./types";
import { SettingsGroup } from "./SettingsGroup";
import { SettingRow, ToggleRow } from "../sections/controls";
import { AutosaveRow, StartupOpenRow } from "../sections/general";
import { Select } from "../../../ui/controls/Select";
import { canUseWindows } from "../../../platform/capabilities";

/** Files › General: what opens and closes, then documents and disk. */
export function GeneralPage({ t, settings, setSettings }: SettingsPageProps) {
  return (
    <>
      {/* What opens: at launch, after the last document, from the tab
          row's +. */}
      {canUseWindows && (
        <SettingsGroup title={t.generalOpenCloseLabel}>
          <StartupOpenRow t={t} settings={settings} setSettings={setSettings} />
          <SettingRow label={t.closeLastLabel}>
            <Select
              className="settings-select"
              aria-label={t.closeLastLabel}
              value={settings.closeLastToStartPage ? "start" : "window"}
              onChange={(e) =>
                setSettings({
                  closeLastToStartPage: e.target.value === "start",
                })
              }
            >
              <option value="window">{t.closeLastWindow}</option>
              <option value="start">{t.closeLastStartPage}</option>
            </Select>
          </SettingRow>
          <SettingRow label={t.addTabLabel}>
            <Select
              className="settings-select"
              aria-label={t.addTabLabel}
              value={settings.addTabShowsStartPage ? "start" : "blank"}
              onChange={(e) =>
                setSettings({
                  addTabShowsStartPage: e.target.value === "start",
                })
              }
            >
              <option value="blank">{t.startupOpenBlank}</option>
              <option value="start">{t.startupOpenStartPage}</option>
            </Select>
          </SettingRow>
        </SettingsGroup>
      )}

      {/* How documents reach the disk - used daily, so above the rarer
          groups. The two draft switches are here, not under Privacy: they
          decide what survives a crash or a close. */}
      <SettingsGroup title={t.settingsFilesGroup}>
        <AutosaveRow t={t} settings={settings} setSettings={setSettings} />
        <ToggleRow
          label={t.openInReadingModeLabel}
          checked={settings.openInReadingMode}
          onChange={(v) => setSettings({ openInReadingMode: v })}
        />
        <ToggleRow
          label={t.privacyDraftRecoveryToggle}
          checked={settings.enableDraftRecovery}
          onChange={(v) => setSettings({ enableDraftRecovery: v })}
        />
        {/* Kept as drafts: only while drafts are kept at all. */}
        {settings.enableDraftRecovery && (
          <ToggleRow
            label={t.privacyKeepUnsavedToggle}
            help={t.privacyKeepUnsavedHelp}
            checked={settings.keepUnsavedOnClose}
            onChange={(v) => setSettings({ keepUnsavedOnClose: v })}
          />
        )}
        <ToggleRow
          label={t.autoSuggestFilenameLabel}
          checked={settings.autoSuggestFilename}
          onChange={(v) => setSettings({ autoSuggestFilename: v })}
        />
        <ToggleRow
          label={t.showHiddenFilesLabel}
          hint={t.showHiddenFilesHint}
          checked={settings.showHiddenFiles}
          onChange={(v) => setSettings({ showHiddenFiles: v })}
        />
      </SettingsGroup>
    </>
  );
}
