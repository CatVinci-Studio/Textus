import { inOrder } from "../../platform/utils/in-order";
import { loadSettings } from "../../platform/prefs/settings-store";
import {
  addedSidebarTabs,
  reserveSidebarTabIds,
} from "../../ui/registry/sidebar-tabs";
import { StartActions } from "../StartActions";
import "../start-page.css";
import type { ComponentType } from "react";
import { FileTree } from "../../panels/files/FileTree";
import {
  TreeTabIcon,
  OutlineTabIcon,
  SearchIcon,
  PluginsTabIcon,
  SettingsIcon,
} from "../../ui/controls/icons";
import { Suspense } from "react";
import { lazyModule } from "../../platform/lazy/lazy-module";
import { lazyComponent } from "../../platform/lazy/lazy-component";
import { canOpenFolder } from "../../platform/capabilities";
import { isPhoneLayout } from "../../platform/phone-layout";
import { usePhoneLayout } from "../../ui/controls/usePhoneLayout";
import { SHOW_OUTLINE_EVENT, sendAppEvent } from "../../platform/utils/events";
import type { Strings } from "../../platform/i18n/strings";
import type { OpenFolder } from "../useOpenFolder";
import type {
  FileOpenHow,
  SearchHitPlace,
} from "../../panels/files/tree-shared";

// The Outline and Search panels load while the window is idle, not with
// it: the Files panel is the one a window opens on.
const Outline = lazyComponent(
  lazyModule("outline", () => import("../../panels/files/Outline"), {
    warm: true,
  }),
  (m) => m.Outline,
);
const SearchPanel = lazyComponent(
  lazyModule("search-panel", () => import("../../panels/files/SearchPanel"), {
    warm: true,
  }),
  (m) => m.SearchPanel,
);

/** What every sidebar tab's panel is given: the window's document and
 *  folder, and its ways to open a file or close the sidebar. */
interface SidebarTabProps {
  t: Strings;
  /** The tree's root and the opened folder. */
  openFolder: OpenFolder;
  activePath: string | null;
  activeContent: string;
  /** The tab in front is a document's (not the start page or a page). */
  activeIsDocument: boolean;
  /** The tab in front, for a jump inside its document. */
  activeTabId: string;
  /** `beside`: in a split beside the document in front. */
  onOpenFile: (path: string, how?: FileOpenHow, at?: SearchHitPlace) => void;
  /** Closes the sidebar. */
  onClose: () => void;
  /** A file or folder was dragged into another folder in the tree. */
  onEntryMoved: (from: string, to: string) => void;
  /** Called out by its key or its icon, it was asked to take the keyboard
   *  (takesKeyboard). */
  focusRequest: boolean;
  onFocusHandled: () => void;
}

/**
 * A panel of the sidebar, registered: an id (what ui-state remembers), its
 * button's name and icon, the panel it opens, and how it is called out.
 * Plugins add panels of the same shape; the panels that are tabs among the
 * documents are registered the same way (tabs/page-panels.tsx). Where one
 * shows, how it opens and closes and how it moves are the window's, the
 * same for all (useSidePanels.ts, sidebar-tab.ts).
 */
export interface SidebarTabDef {
  id: string;
  label: (t: Strings) => string;
  Icon: ComponentType;
  Panel: ComponentType<SidebarTabProps>;
  /** The command that calls it out (commands.json), if it has one. */
  command?: string;
  /** Whether, called out, it takes the keyboard (Search's box), as the
   *  window is now. */
  takesKeyboard?: (now: { hasFolder: boolean }) => boolean;
  /** Brought to the front when a folder opens (Files). */
  showsFolder?: true;
  /** Not among the rail's icons (Settings: the gear at its foot). */
  railFoot?: boolean;
  /** Not on a phone: its way in there is a menu (Outline the document's ⋯,
   *  Settings ☰) or Settings (Plugins). */
  offPhone?: boolean;
  /** On a phone, what its key opens instead (the outline's menu). */
  phoneWayIn?: () => void;
}

/** A panel with nothing to show: what is so, and Open Folder (but on a
 *  phone, whose ☰ has it). New and Open are the menu's. */
function OpenFolderNote({ text, t }: { text: string; t: Strings }) {
  const phone = usePhoneLayout();
  return (
    <div className="tx-pane-empty">
      <span>{text}</span>
      {!phone && <StartActions t={t} only={["open-folder"]} primary={false} />}
    </div>
  );
}

function FilesPanel({
  t,
  openFolder,
  activePath,
  onOpenFile,
  onEntryMoved,
}: SidebarTabProps) {
  const phone = usePhoneLayout();
  if (!openFolder.treeRoot)
    // No folder: so a window with nothing open is never a dead end. A
    // phone's ☰ has Open Folder; the line says so.
    return phone ? (
      <p className="tx-list-note">{t.sidebarStartHint}</p>
    ) : (
      <OpenFolderNote text={t.sidebarNoFolder} t={t} />
    );
  return (
    <FileTree
      root={openFolder.treeRoot}
      onRootChange={openFolder.setTreeRoot}
      reveal={openFolder.revealed}
      folder={openFolder.folder}
      activePath={activePath}
      onFileSelect={onOpenFile}
      onOpenAsFolder={canOpenFolder ? openFolder.openFolder : undefined}
      onCloseFolder={openFolder.closeFolder}
      onEntryMoved={onEntryMoved}
    />
  );
}

const BUILT_IN: SidebarTabDef[] = [
  {
    id: "tree",
    label: (t) => t.treeTab,
    Icon: TreeTabIcon,
    Panel: FilesPanel,
    command: "show-files",
    showsFolder: true,
  },
  {
    id: "outline",
    label: (t) => t.outlineTab,
    Icon: OutlineTabIcon,
    Panel: ({ activeContent, activeTabId, activeIsDocument }) => (
      <Outline
        content={activeIsDocument ? activeContent : null}
        tabId={activeTabId}
      />
    ),
    command: "show-outline",
    offPhone: true,
    phoneWayIn: () => sendAppEvent(SHOW_OUTLINE_EVENT),
  },
  {
    id: "search",
    label: (t) => t.searchTab,
    Icon: SearchIcon,
    Panel: ({
      t,
      openFolder,
      onOpenFile,
      focusRequest,
      onFocusHandled,
      activeContent,
      activeTabId,
      activeIsDocument,
    }) =>
      // Over the folder the tree shows: the opened one, else the
      // document's.
      openFolder.treeRoot ? (
        <SearchPanel
          root={openFolder.folder ?? openFolder.treeRoot}
          onOpen={(path, at) => onOpenFile(path, undefined, at)}
          focusRequest={focusRequest}
          onFocusHandled={onFocusHandled}
          front={
            activeIsDocument
              ? { content: activeContent, tabId: activeTabId }
              : null
          }
        />
      ) : (
        <OpenFolderNote text={t.searchNoFolder} t={t} />
      ),
    command: "search-files",
    // No folder yet: a request left standing would take the keyboard later.
    takesKeyboard: ({ hasFolder }) => hasFolder,
  },
];

// The plugin list, loaded when the puzzle first opens it (it registers
// plugins' own sidebar tabs here, so not before).
const PluginsPanel = lazyComponent(
  lazyModule(
    "plugins-panel",
    () => import("../../panels/settings/pages/PluginsPanel"),
  ),
  (m) => m.PluginsPanel,
);

/** Plugins: where they run, the desktop - the list and the ways to add one;
 *  a plugin's page opens in a tab of its own. Asked when the tabs are
 *  listed, not when this loads. */
const PLUGINS_TAB: SidebarTabDef = {
  id: "plugins",
  label: (t) => t.extensionsTabPlugins,
  Icon: PluginsTabIcon,
  Panel: ({ t }) => (
    <Suspense fallback={null}>
      <PluginsPanel t={t} />
    </Suspense>
  ),
  command: "manage-plugins",
  offPhone: true,
};

// Settings' pages, loaded when the gear first opens them.
const SettingsNavPanel = lazyComponent(
  lazyModule(
    "settings-nav",
    () => import("../../panels/settings/tab/SettingsNavPanel"),
  ),
  (m) => m.SettingsNavPanel,
);

/** Settings: its pages, opened by the rail's gear (desktop); the page
 *  picked shows in the window's Settings tab. */
const SETTINGS_TAB: SidebarTabDef = {
  id: "settings",
  label: (t) => t.settingsTitle,
  Icon: SettingsIcon,
  Panel: () => (
    <Suspense fallback={null}>
      <SettingsNavPanel />
    </Suspense>
  ),
  command: "settings",
  railFoot: true,
  // A phone opens Settings from ☰, as a sheet (SettingsLayer).
  offPhone: true,
};

/** The first tab, Files: where the sidebar opens with nothing remembered. */
export const DEFAULT_SIDEBAR_TAB = BUILT_IN[0].id;

/** The panel a folder opened is shown in. */
export const FOLDER_PANEL = BUILT_IN.find((tab) => tab.showsFolder)!.id;

/** Textus's own tabs (Files, Outline, Search, Plugins): always first,
 *  apart from the ones plugins add. */
export function isOwnTab(id: string): boolean {
  return (
    id === PLUGINS_TAB.id ||
    id === SETTINGS_TAB.id ||
    BUILT_IN.some((tab) => tab.id === id)
  );
}
reserveSidebarTabIds(isOwnTab);

/** The tabs, in the header's order: as the user dragged them, a tab new
 *  since then where it comes - Textus's own before any a plugin adds. */
export function sidebarTabs(): SidebarTabDef[] {
  const all = railTabs();
  return [
    ...all.filter((tab) => isOwnTab(tab.id)),
    ...all.filter((tab) => !isOwnTab(tab.id)),
  ];
}

/** The tabs as the rail shows them: plugins' pinned among Textus's own.
 *  A tablet's layout is the desktop's, and so are its tabs. */
export function railTabs(): SidebarTabDef[] {
  const phone = isPhoneLayout();
  return orderTabs(
    [
      ...[...BUILT_IN, PLUGINS_TAB, SETTINGS_TAB].filter(
        (tab) => !(phone && tab.offPhone),
      ),
      ...addedSidebarTabs(),
    ],
    loadSettings().activityRailOrder,
  );
}

/** `tabs` in `order`, those it doesn't name kept after the one before them. */
export function orderTabs<T extends { id: string }>(
  tabs: readonly T[],
  order: readonly string[],
): T[] {
  const out = order
    .map((id) => tabs.find((tab) => tab.id === id))
    .filter((tab): tab is T => !!tab);
  tabs.forEach((tab, i) => {
    if (out.includes(tab)) return;
    const before = i > 0 ? out.indexOf(tabs[i - 1]) : -1;
    out.splice(before + 1, 0, tab);
  });
  return out;
}

/** The rail's order with the tabs shown in `shown`'s order (a rail
 *  dragged), those not shown (hidden from the rail) kept where they were. */
export function railOrder(shown: readonly string[]): string[] {
  return inOrder(railTabs(), (tab) => tab.id, shown).map((tab) => tab.id);
}

/** What a tab's key opens on a phone where the tab isn't there, if any. */
export function phoneWayIn(id: string): (() => void) | undefined {
  return BUILT_IN.find((tab) => tab.id === id)?.phoneWayIn;
}

/** The tab with this id, or Files for one no longer there. */
export function sidebarTab(id: string): SidebarTabDef {
  return sidebarTabs().find((t) => t.id === id) ?? BUILT_IN[0];
}
