import {
  SIDEBAR_TEXT_SIZES,
  type SidebarTextSize,
} from "../../../platform/prefs/settings-values";
import { DEFAULT_SETTINGS } from "../../../platform/prefs/settings-table";
import { isMobileApp } from "../../../platform/capabilities";
import { isPhoneLayout } from "../../../platform/phone-layout";
import { Select } from "../../../ui/controls/Select";
import type { SettingsPageProps } from "../pages/types";
import { SettingRow } from "./controls";
import { FontRow } from "./font-row";
import { InterfaceSizeRow } from "./interface-size";
import { SettingsFold } from "./settings-fold";

const SIDEBAR_NAMES = {
  smaller: "sidebarTextSmaller",
  same: "sidebarTextSame",
} as const satisfies Record<SidebarTextSize, string>;

/** The interface's own text - its font, its size, the sidebar's - folded
 *  under one row, as the document's is (DocTextFold). */
export function InterfaceTextFold({
  t,
  settings,
  setSettings,
}: Pick<SettingsPageProps, "t" | "settings" | "setSettings">) {
  const sized = isMobileApp
    ? !settings.uiSizeFollowsSystem
    : settings.uiTextScale !== DEFAULT_SETTINGS.uiTextScale;
  const custom =
    settings.uiFont !== "" ||
    sized ||
    settings.sidebarText !== DEFAULT_SETTINGS.sidebarText;
  return (
    <SettingsFold
      label={t.interfaceTextLabel}
      value={custom ? t.docTextCustom : t.interfaceTextDefault}
    >
      <FontRow
        t={t}
        label={t.interfaceFontLabel}
        auto={t.appearanceSystem}
        language={settings.language}
        value={settings.uiFont}
        onPick={(uiFont) => setSettings({ uiFont })}
      />
      <InterfaceSizeRow t={t} settings={settings} setSettings={setSettings} />
      {/* A phone's lists are at the interface's size already. */}
      {!isPhoneLayout() && (
        <SettingRow label={t.sidebarTextLabel}>
          <Select
            className="settings-select"
            aria-label={t.sidebarTextLabel}
            value={settings.sidebarText}
            onChange={(e) =>
              setSettings({ sidebarText: e.target.value as SidebarTextSize })
            }
          >
            {SIDEBAR_TEXT_SIZES.map((size) => (
              <option key={size} value={size}>
                {t[SIDEBAR_NAMES[size]]}
              </option>
            ))}
          </Select>
        </SettingRow>
      )}
    </SettingsFold>
  );
}
