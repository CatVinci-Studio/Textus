import { splitHere } from "../menu/split-here";
import { openCommandPalette } from "../command-palette-entry";
import { openReportProblem } from "../report/report-open";
import { cycleRegion } from "../regions";
import { copyPath } from "../../editor/clipboard-note/copy-path";
import {
  adjacentTabId,
  type DocTab,
  type HelpDoc,
} from "../../editor/document/doc-tabs";
import type { PandocSettings } from "../../panels/export/pandoc-options";
import type { PdfLayout } from "../../panels/export/pdf-page";
import { canToggleFullscreen, hasAppMenu } from "../../platform/capabilities";
import { familyOf } from "../../platform/commands/command-table";
import type { Strings } from "../../platform/i18n/strings";
import { lazyModule } from "../../platform/lazy/lazy-module";
import { runMenuItemHere } from "../../platform/menu-events";
import type { DiagramEngine } from "../../platform/prefs/SettingsContext";
import type { FormatBarSide } from "../../platform/prefs/settings-values";
import { thisWindow } from "../../platform/this-window";
import {
  EDIT_ACTION_EVENT,
  FIND_NEXT_EVENT,
  INSERT_BLOCK_EVENT,
  INSERT_LINK_EVENT,
  SHOW_REPLACE_EVENT,
  TOGGLE_BLOCK_EVENT,
  TOGGLE_FIND_REPLACE_EVENT,
  TOGGLE_FLOATING_CHAT_EVENT,
  TOGGLE_MARK_EVENT,
  TRACK_CHANGES_EVENT,
  TRIGGER_COMPLETION_EVENT,
  TRIGGER_GRAMMAR_CHECK_EVENT,
  ZOOM_EVENT,
  sendAppEvent,
} from "../../platform/utils/events";
import { afterComposition } from "../../platform/utils/ime";
import { editInFocus } from "../../ui/controls/edit-in-focus";
import { closeSplit } from "../../ui/layout/store";
import { runCommand } from "../../ui/registry/commands";
import { PLUGIN_SETTINGS } from "../../ui/registry/menu/plugin-menu";

/** What the window gives its commands to work with, read as one runs. */
export interface CommandHandlers {
  activeTabId: string;
  setActiveTabId: (id: string) => void;
  /** The window's tabs as they are, for a step among them. */
  tabs: () => readonly DocTab[];
  /** Read with pending edits flushed, so an export carries what is on
   *  screen. */
  liveTabs: () => DocTab[];
  t: Strings;
  pdfPageNumbers: boolean;
  pdfLayout: PdfLayout;
  pdfLightColors: boolean;
  diagramEngine: DiagramEngine;
  /** Settings › Editor › Export, for a Pandoc export. */
  pandocSettings: PandocSettings;
  onToggleSidebar: () => void;
  onToggleAgentPanel: () => void;
  onToggleSplitView: () => void;
  onToggleZenMode: () => void;
  onToggleTextusAi: () => void;
  onToggleTypewriter: () => void;
  /** View › Dark Mode: light to dark and back, from what is shown. */
  onToggleAppearance: () => void;
  /** View › Editor theme: the theme with this id. */
  onTheme: (id: string) => void;
  toggleSourceMode: () => void;
  onOpenSettings: () => void;
  /** Textus › Check for Updates…: Settings › About, checking. */
  onCheckUpdates: () => void;
  /** Settings › Extensions › Plugins, at plugin `id`'s page if given. */
  onOpenPluginSettings: (id?: string) => void;
  /** View › Format Bar: put on an edge, or hidden (null). */
  onFormatBar: (side: FormatBarSide | null) => void;
  /** A sidebar panel's own key: that panel, or the sidebar away (#687). */
  togglePanel: (id: string) => void;
  /** Opens the sidebar on a panel, which takes the keyboard if it does
   *  (Search's box). */
  showPanel: (id: string) => void;
  onToggleReadOnly: () => void;
  /** View › Mode › Default: the rendered editor, the document writable. */
  onViewModeDefault: () => void;
  addBlankTab: () => void;
  openFileDialog: () => Promise<void>;
  openRecentFile: (path: string) => Promise<void>;
  openFolderDialog: () => Promise<void>;
  openFolder: (path: string) => void;
  closeFolder: () => void;
  saveTab: (tabId: string) => Promise<boolean>;
  saveTabAs: (tabId: string) => Promise<boolean>;
  requestCloseTab: (tabId: string) => void;
  /** File > Reopen Closed Tab (close-flow.ts). */
  reopenClosedTab: () => void;
  openHelpTab: (doc: HelpDoc) => void;
  startWelcomeTutorial: () => void;
  /** Help > Join the Community: the website's page in the UI's language. */
  openCommunity: () => void;
  /** Help > Online Tutorials: the website's page in the UI's language. */
  openTutorials: () => void;
  /** The phone menu's Documents. */
  onOpenDocuments: () => void;
  /** The phone menu's Share (iOS share sheet). */
  shareActiveTab: () => Promise<void>;
}

/** What a command does: `rest` is what follows a family's name in the id
 *  asked for ("h1" of "insert-block:h1"), else "". */
type Runner = (h: CommandHandlers, rest: string) => void;

// Export loads the first time it is asked for, not with the window.
const exporters = lazyModule(
  "exporters",
  () => import("../../panels/export/exporters"),
);
const pluginExport = lazyModule(
  "plugin-export",
  () => import("../../panels/export/plugin-export"),
);

const activeTab = (h: CommandHandlers) =>
  h.liveTabs().find((tab) => tab.id === h.activeTabId);

/** The tab beside the one in front, `step` along. */
function stepTab(h: CommandHandlers, step: 1 | -1): void {
  const next = adjacentTabId(h.tabs(), h.activeTabId, step);
  if (next) h.setActiveTabId(next);
}

const HELP_TABS: readonly HelpDoc[] = ["markdown", "agent", "licenses"];

/** The backend's own (windows, quitting, the recent list): asked of it, as
 *  a click on the native item is. A window with no backend menu has none. */
const backend =
  (id: string): Runner =>
  () => {
    if (hasAppMenu)
      void runMenuItemHere(id).catch(() => {
        // A failed menu command is the backend's to report.
      });
  };

const edit =
  (action: string): Runner =>
  () =>
    sendAppEvent(EDIT_ACTION_EVENT, action);

/**
 * How every command runs, by its name in the command table (commands.json);
 * a name ending in ":" is a family's, run with the rest of the id. The one
 * place an action is written: a menu item, a key, a button and the palette
 * all run a command by name (ui/registry/commands.ts).
 */
export const RUNNERS: Record<string, Runner> = {
  // Textus
  "check-updates": (h) => h.onCheckUpdates(),
  settings: (h) => h.onOpenSettings(),
  quit: backend("quit"),
  // File
  "new-file": (h) => h.addBlankTab(),
  "new-window": backend("new-window"),
  "open-file": (h) => void h.openFileDialog(),
  "open-folder": (h) => void h.openFolderDialog(),
  "recent:": (h, path) => void h.openRecentFile(path),
  "recent-folder:": (h, path) => h.openFolder(path),
  "recent-clear": backend("recent-clear"),
  "close-folder": (h) => h.closeFolder(),
  "save-file": (h) => void h.saveTab(h.activeTabId),
  "save-file-as": (h) => void h.saveTabAs(h.activeTabId),
  "export-pdf": (h) => {
    const tab = activeTab(h);
    if (tab)
      void exporters.load().then((m) =>
        m.exportPdf(tab, h.t, {
          pageNumbers: h.pdfPageNumbers,
          lightColors: h.pdfLightColors,
          layout: h.pdfLayout,
        }),
      );
  },
  "export-html": (h) => {
    const tab = activeTab(h);
    if (tab) void exporters.load().then((m) => m.exportHtml(tab, h.t));
  },
  // The rest is the pandoc writer's name (docx, epub, ...).
  "export-pandoc:": (h, writer) => {
    const tab = activeTab(h);
    if (tab)
      void exporters
        .load()
        .then((m) =>
          m.exportViaPandoc(
            tab,
            writer,
            h.t,
            h.diagramEngine,
            h.pandocSettings,
          ),
        );
  },
  // The rest is the format's key, `<plugin id>#<format id>`.
  "plugin-export:": (h, format) => {
    const tab = activeTab(h);
    if (tab)
      void pluginExport.load().then((m) => m.exportViaPlugin(tab, format, h.t));
  },
  "copy-path": (h) => {
    const path = activeTab(h)?.path;
    if (path) copyPath(path);
  },
  "close-tab": (h) => h.requestCloseTab(h.activeTabId),
  "reopen-closed-tab": (h) => h.reopenClosedTab(),
  share: (h) => void h.shareActiveTab(),
  documents: (h) => h.onOpenDocuments(),
  // Edit: Undo, Redo and Select All go where the keyboard is.
  undo: () => editInFocus("undo"),
  redo: () => editInFocus("redo"),
  "select-all": () => editInFocus("select-all"),
  cut: edit("cut"),
  copy: edit("copy"),
  paste: edit("paste"),
  "copy-as-plain-text": edit("copy-as-plain-text"),
  "copy-as-html": edit("copy-as-html"),
  "paste-as-plain-text": edit("paste-as-plain-text"),
  "find-replace": () => sendAppEvent(TOGGLE_FIND_REPLACE_EVENT),
  replace: () => sendAppEvent(SHOW_REPLACE_EVENT),
  "find-next": () => sendAppEvent(FIND_NEXT_EVENT),
  // Format
  "toggle-mark:": (_, mark) => sendAppEvent(TOGGLE_MARK_EVENT, mark),
  "insert-link": () => sendAppEvent(INSERT_LINK_EVENT),
  "insert-block:": (_, kind) =>
    afterComposition(() => sendAppEvent(INSERT_BLOCK_EVENT, kind)),
  "toggle-block:": (_, kind) => sendAppEvent(TOGGLE_BLOCK_EVENT, kind),
  // View
  "toggle-sidebar": (h) => h.onToggleSidebar(),
  "toggle-agent-panel": (h) => h.onToggleAgentPanel(),
  "toggle-textus-ai": (h) => h.onToggleTextusAi(),
  "format-bar-top": (h) => h.onFormatBar("top"),
  "format-bar-left": (h) => h.onFormatBar("left"),
  "format-bar-right": (h) => h.onFormatBar("right"),
  "format-bar-hidden": (h) => h.onFormatBar(null),
  "view-mode-default": (h) => h.onViewModeDefault(),
  "toggle-source-mode": (h) => h.toggleSourceMode(),
  "toggle-split-view": (h) => h.onToggleSplitView(),
  "toggle-read-only": (h) => h.onToggleReadOnly(),
  "track-changes": () => sendAppEvent(TRACK_CHANGES_EVENT, "toggle"),
  "toggle-zen-mode": (h) => h.onToggleZenMode(),
  "toggle-typewriter-mode": (h) => h.onToggleTypewriter(),
  "toggle-appearance": (h) => h.onToggleAppearance(),
  "theme:": (h, id) => h.onTheme(id),
  "command-palette": () => void openCommandPalette(),
  "split-right": () => splitHere("row"),
  "split-down": () => splitHere("column"),
  "close-split": () => closeSplit(),
  "zoom-in": () => sendAppEvent(ZOOM_EVENT, "in"),
  "zoom-out": () => sendAppEvent(ZOOM_EVENT, "out"),
  "zoom-reset": () => sendAppEvent(ZOOM_EVENT, "reset"),
  fullscreen: () => {
    if (!canToggleFullscreen) return;
    void (async () => {
      const win = thisWindow();
      await win.setFullscreen(!(await win.isFullscreen()));
    })();
  },
  // Plugins: the rest is a plugin's command, or its page in Settings.
  "manage-plugins": (h) => h.onOpenPluginSettings(),
  "plugin-command:": (h, rest) => {
    if (rest.startsWith(PLUGIN_SETTINGS))
      h.onOpenPluginSettings(rest.slice(PLUGIN_SETTINGS.length));
    else runCommand(rest);
  },
  // Window
  "close-window": backend("close-window"),
  // Help
  "help-doc:": (h, doc) => {
    if (doc === "welcome") return h.startWelcomeTutorial();
    const tab = HELP_TABS.find((name) => name === doc);
    if (tab) h.openHelpTab(tab);
  },
  "help-tutorials": (h) => h.openTutorials(),
  "help-community": (h) => h.openCommunity(),
  "help-report": () => openReportProblem(),
  // No menu shows these: a key's, a button's.
  "next-tab": (h) => stepTab(h, 1),
  "previous-tab": (h) => stepTab(h, -1),
  "next-region": () => cycleRegion(1),
  "previous-region": () => cycleRegion(-1),
  // The sidebar's panels, by the ids they are registered under
  // (frame/sidebar-tabs.tsx).
  "search-files": (h) => h.showPanel("search"),
  "show-files": (h) => h.togglePanel("tree"),
  "show-outline": (h) => h.togglePanel("outline"),
  "trigger-completion": () => sendAppEvent(TRIGGER_COMPLETION_EVENT),
  "trigger-grammar-check": () => sendAppEvent(TRIGGER_GRAMMAR_CHECK_EVENT),
  "toggle-floating-chat": () => sendAppEvent(TOGGLE_FLOATING_CHAT_EVENT),
};

/** The runner of the command `id` and what it is given: its own, else its
 *  family's. */
export function runnerOf(id: string): [Runner, string] | undefined {
  if (RUNNERS[id]) return [RUNNERS[id], ""];
  const family = familyOf(id);
  return family && RUNNERS[family]
    ? [RUNNERS[family], id.slice(family.length)]
    : undefined;
}
