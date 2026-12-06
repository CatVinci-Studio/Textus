import { Segmented } from "../../engine/controls/Segmented";
import { Suspense, useState } from "react";
import type { SettingsPageProps } from "./types";
import { PluginsPage } from "./PluginsPage";
import { CreateStudio } from "./create-chat-lazy";
import {
  extensionsStartTab,
  extensionsTabs,
  openExtensionsTab,
  type ExtensionsTab,
} from "./extensions-tab";

/**
 * Settings › Extensions, a phone's: the plugins, and Create, where Textus AI
 * makes a theme, a plugin or a skill. Themes and skills are pages of their own.
 */
export function ExtensionsPage(props: SettingsPageProps) {
  const { t } = props;
  const [picked, setTabState] = useState<ExtensionsTab>(extensionsStartTab);
  const tabs = extensionsTabs();
  const tab = tabs.includes(picked) ? picked : tabs[0];
  const setTab = (next: ExtensionsTab) => {
    openExtensionsTab(next);
    setTabState(next);
  };
  const label: Record<ExtensionsTab, string> = {
    plugins: t.extensionsTabPlugins,
    create: t.extensionsTabCreate,
  };
  return (
    <>
      {/* One tab alone (an iPhone's Plugins) needs no row to pick it. */}
      {tabs.length > 1 && (
        <Segmented
          className="extensions-tabs"
          label={t.navExtensions}
          options={tabs.map((id) => ({ id, label: label[id] }))}
          value={tab}
          onChange={setTab}
        />
      )}
      {!props.indexing && (
        <div
          role="tabpanel"
          aria-label={label[tab]}
          className="extensions-panel"
        >
          {tab === "plugins" && <PluginsPage {...props} />}
          {tab === "create" && (
            <Suspense fallback={null}>
              <CreateStudio t={t} />
            </Suspense>
          )}
        </div>
      )}
    </>
  );
}
