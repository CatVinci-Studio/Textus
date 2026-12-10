import { useContentMin } from "../../../ui/frame/content-min";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { ChevronIcon } from "../../../ui/controls/icons";
import { pageComponent } from "../builtin-pages";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import { useMarginAvailable } from "../../ai/margin/margin-room";
import { runAppCommand } from "../../../ui/registry/commands";
import { settingsPage, settingsPages } from "../settings-pages";
import { useReveal } from "../SettingsSearch";
import type { SearchEntry } from "../settings-search";
import {
  onSettingsPageShown,
  openSettingsPage,
  setSettingsPageShown,
  settingsListShown,
  showSettingsList,
} from "../../../ui/registry/settings-nav";
import { TablePage } from "../pages/TablePage";
import { pageProps, type ShortcutCommand } from "../pages/types";
import type { FixedShortcutGroup } from "../../../ui/registry/fixed-shortcuts";
import "../SettingsPanel.css";
import "./settings-tab.css";

export interface SettingsTabProps {
  /** The page to show; "updates" is About, checking at once. */
  page?: string;
  /** A search result's row to go to on it. */
  jump?: SearchEntry;
  onOpenFile: (path: string) => void;
  onFilesDeleted?: (paths: string[]) => void;
  docPath?: string | null;
  fixedShortcuts?: FixedShortcutGroup[];
  pluginCommands?: ShortcutCommand[];
}

/**
 * Settings as a tab (desktop): one page, the one picked in the sidebar's
 * list of them (SettingsNavPanel) - replaced, not opened beside. The list
 * says which it is, so the page doesn't: only its sections.
 */
export function SettingsTab({
  page = "common",
  jump,
  onOpenFile,
  onFilesDeleted,
  docPath = null,
  fixedShortcuts = [],
  pluginCommands = [],
}: SettingsTabProps) {
  const { settings, setSettings, t } = useSettings();
  const marginAvailable = useMarginAvailable();
  const content = useRef<HTMLDivElement>(null);
  const id = page === "updates" ? "about" : page;
  const shown = settingsPage(id) ?? settingsPages()[0];
  const Page = pageComponent(shown);
  useEffect(() => setSettingsPageShown(shown.id), [shown.id]);
  const listShown = useSyncExternalStore(
    onSettingsPageShown,
    settingsListShown,
  );
  useReveal(content, jump ?? null);
  useContentMin(content, ".settings-tab-page");
  const props = pageProps({
    t,
    settings,
    setSettings,
    marginAvailable,
    openPage: (to) => openSettingsPage(to),
    openHelp: (doc) => runAppCommand(`help-doc:${doc}`),
    onOpenFile,
    onFilesDeleted,
    docPath,
    fixedShortcuts,
    pluginCommands,
  });
  return (
    // The page held where it was as the island changes width (carry.ts).
    <div
      className="settings-tab tx-scroll-reveal"
      ref={content}
      data-frame-carry=""
    >
      <div className="settings-tab-page settings-content" data-frame-column="">
        {/* The list of pages is the sidebar's: with it put away, the way
            back to it. */}
        {!listShown && (
          <button
            type="button"
            className="tx-button text-button settings-back-button"
            onClick={showSettingsList}
          >
            <ChevronIcon className="settings-back-chevron" />
            {t.settingsTitle}
          </button>
        )}
        {shown.id === "about" ? (
          <TablePage
            {...props}
            page="about"
            checkUpdates={page === "updates"}
          />
        ) : (
          <Page {...props} />
        )}
      </div>
    </div>
  );
}
