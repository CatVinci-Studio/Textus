import type { SettingsPageProps } from "./types";
import { SettingsGroup } from "./SettingsGroup";
import {
  AutosaveRow,
  LanguageRow,
  StartupOpenRow,
  UpdateChannelRow,
} from "../sections/general";
import { ThemeSection } from "../sections/theme";
import { InterfaceSizeRow } from "../sections/interface-size";
import { ImageStorageSection } from "../sections/images";
import { ContentWidthRow } from "./AppearancePage";
import { FormatBarRow } from "./EditorPage";
import { canAutoUpdate, canUseWindows } from "../../../platform/capabilities";

/** Common: the dozen settings most changed, each the very row its own page
 *  has. Nothing lives here only, so the search leaves this page out. */
export function CommonPage({
  t,
  settings,
  setSettings,
  docPath,
}: SettingsPageProps) {
  const row = { t, settings, setSettings };
  return (
    <>
      <SettingsGroup title={t.navAppearance}>
        <LanguageRow {...row} />
        <ThemeSection t={t} />
        <InterfaceSizeRow {...row} />
        <ContentWidthRow {...row} />
      </SettingsGroup>
      <SettingsGroup title={t.navEditing}>
        <FormatBarRow {...row} />
      </SettingsGroup>
      <SettingsGroup title={t.settingsFilesGroup}>
        {canUseWindows && <StartupOpenRow {...row} />}
        <AutosaveRow {...row} />
        <ImageStorageSection t={t} docPath={docPath ?? null} />
      </SettingsGroup>
      {canAutoUpdate && (
        <SettingsGroup title={t.settingsUpdatesGroup}>
          <UpdateChannelRow t={t} />
        </SettingsGroup>
      )}
    </>
  );
}
