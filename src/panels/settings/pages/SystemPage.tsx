import type { SettingsPageProps } from "./types";
import { SettingsGroup } from "./SettingsGroup";
import { AdvancedFold, ToggleRow } from "../sections/controls";
import { CliCommandSection, DefaultEditorSection } from "../sections/general";
import { BackgroundSection } from "../sections/background";
import { ProxySection } from "../sections/proxy";
import {
  canDropFilesIntoTree,
  canTrashFiles,
  canInstallCliCommand,
  canSetDefaultEditor,
  canUseWindows,
} from "../../../platform/capabilities";

/** Advanced › System: the system's integrations, then the network proxy
 *  and the file tree's two confirmations folded at the end. */
export function SystemPage({ t, settings, setSettings }: SettingsPageProps) {
  return (
    <>
      {/* A desktop's own: the phone has no windows to close, no default
          editor and no terminal. */}
      {(canUseWindows || canSetDefaultEditor || canInstallCliCommand) && (
        <SettingsGroup title={t.generalSystemLabel}>
          {canSetDefaultEditor && <DefaultEditorSection t={t} />}
          {canUseWindows && <BackgroundSection t={t} />}
          {canInstallCliCommand && <CliCommandSection t={t} />}
        </SettingsGroup>
      )}

      {/* Rarely changed, and for those who know their network: one fold,
          one level deep. */}
      <AdvancedFold t={t}>
        <ProxySection t={t} settings={settings} setSettings={setSettings} />
        {canDropFilesIntoTree && (
          <ToggleRow
            label={t.confirmTreeCopyLabel}
            checked={settings.confirmTreeCopy}
            onChange={(v) => setSettings({ confirmTreeCopy: v })}
          />
        )}
        {canTrashFiles && (
          <ToggleRow
            label={t.confirmTreeTrashLabel}
            checked={settings.confirmTreeTrash}
            onChange={(v) => setSettings({ confirmTreeTrash: v })}
          />
        )}
      </AdvancedFold>
    </>
  );
}
