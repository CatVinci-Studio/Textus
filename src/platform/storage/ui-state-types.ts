/** The fields of the UI state (ui-state.ts), and what some of them hold. */
export interface UiState {
  /** The onboarding tour's step. */
  tutorialProgress: unknown;
  agentPanelOpen: boolean;
  /** The width a panel keeps (the AI's, Settings', a plugin page's;
   *  an iPad's docked AI), in Medium's pixels. */
  panelPx: number;
  /** The sidebar's width as last dragged, in Medium's pixels. */
  sidebarPx: number;
  /** The AI composer's box as last dragged taller; 0 grows by its text. */
  composerPx: number;
  /** Both as kept before 1.4.1, in the first design's pixels. */
  panelWidth: number;
  sidebarWidth: number;
  /** Whether the sidebar was left open. */
  sidebarOpen: boolean;
  /** The sidebar tab last shown: files, outline or clipboard. */
  sidebarTab: string;
  /** Rust's (commands/prefs.rs, recents.rs): the last editor window's
   *  inner size and place, in logical pixels, whether it was left
   *  maximized or full screen, and the recent files and folders of
   *  File › Open Recent, newest first. */
  editorWindowSize: [number, number];
  editorWindowPosition: [number, number];
  editorWindowMode: "normal" | "maximized" | "fullscreen";
  recentFiles: string[];
  recentFolders: string[];
  /** iOS: recently opened documents, newest first. */
  iosRecentDocuments: unknown;
  /** iOS: the document list's layout. */
  documentListView: string;
  /** The chrome colours last derived from the selected imported theme, so the
   *  boot script can paint the next window's first frame: deriving them takes a
   *  CSS engine, which Rust lacks. A cache, refreshed on every load. */
  themeChrome: ThemeChromeCache;
  /** The skills last run from the composer, newest first. */
  recentSkills: string[];
  /** What each external agent last offered to set and its commands, for
   *  its menus before its session starts. A cache; validated on read. */
  agentOffers: unknown;
  /** The folder last opened in the sidebar, or null after Close Folder; the
   *  session's first window opens it again. */
  openFolder: string | null;
  /** The AI project folder that Open Folder set, so a later Open or Close
   *  Folder may change it but leaves one the user chose alone. */
  agentRootFromFolder: string;
  /** Where each recent document was left (its caret, the place it was
   *  read at), by path, least recent first, with the file's version then
   *  (an entry from before versions, with `mtime`, is dropped). */
  lastCarets: Record<
    string,
    {
      version: string;
      offset?: number;
      pos?: number;
      /** How `pos` counts (last-places.ts); absent before 1.5.0. */
      model?: number;
      scroll?: { block: number; into: number };
    }
  >;
  /** Tables' dragged column widths, by document, the least recently changed
   *  first (editor/tables/table-widths-store.ts). */
  tableWidths: Record<
    string,
    {
      header: string;
      text: string;
      widths: number[];
      nth: number;
      of: number;
      only: boolean;
    }[]
  >;
  /** The Files tab's filter: documents only, or every file. */
  fileSearchScope: string;
  /** The file tree's order: "name" or "modified". */
  fileTreeSort: string;
  /** Before `showHiddenFiles` was a setting: "1" when the tree showed hidden
   *  files. Read once by `migrateTreeHidden`, then left "0". */
  fileTreeHidden: string;
  /** The documents left read-only (View › Read Only), by path. */
  readOnlyPaths: string[];
  /** The documents reading mode was turned off for, by path: they open
   *  editable even with Settings' openInReadingMode on. */
  editablePaths: string[];
  /** Documents pinned in their row, by path (document/pinned.ts). */
  pinnedPaths: string[];
  /** Files Textus AI left something in, by path: revisions waiting, a file
   *  it made waiting to be kept, a file it wrote straight in. */
  aiFileMarks: Record<string, AiFileMark>;
  /** Embeds folded, and opened as cards, kept apart before: moved into
   *  foldedBlocks and openedBlocks the first time an embed is drawn. */
  foldedEmbeds: string[];
  /** The drawn blocks folded (editor/fold/block-fold.ts), by document and
   *  place, oldest first. */
  foldedBlocks: string[];
  /** The drawn blocks opened by hand, so one folded in a narrow column
   *  stays open. */
  openedBlocks: string[];
  openedEmbeds: string[];
  /** The plugin suggestion card's answers by situation: how many times
   *  Later put it off, or "never" (plugins/store/plugin-card.ts). */
  pluginCardAnswers: Record<string, number | "never">;
  /** The plugins whose first scheduled job brought up the notice about
   *  background mode, once each. */
  pluginsToldOfSchedule: string[];
  /** "plugin key" pairs whose manifest key was someone else's, told once. */
  pluginKeysTold: string[];
  /** Settings › Extensions: the kinds whose Available list is folded. */
  extensionsFolded: string[];
  /** Settings › Shortcuts: the groups folded, and - for the one folded by
   *  default (the fixed shortcuts) - opened. */
  shortcutsFolded: string[];
  shortcutsOpened: string[];
  /** The folder a document was last saved into with Save As, where the
   *  next untitled one is offered to go when no folder is open. */
  lastSaveFolder: string;
  /** Each project's tabs as it was left, by folder, the one in front last
   *  (app/start-project.ts). */
  projectTabs: Record<string, string[]>;
  /** Each folder's plugin settings, by folder: used, or left out - asked
   *  the first time one is opened with any (plugins/store/plugin-settings). */
  pluginFolders: Record<string, "use" | "skip">;
  /** The composer's Deep thinking and web search, as last left. */
  deepThinking: boolean;
  webSearch: boolean;
  /** The Agent mode last picked. */
  lastAgentMode: { mode: string } | null;
  /** Web page tabs' address bar folded away. */
  webPageBarHidden: boolean;
  /** Plugins' floating views: where each was and whether it was open. */
  floatingViews: Record<string, unknown>;
}

export interface ThemeChromeCache {
  /** The imported theme (`Settings.themeId`) they were derived from. */
  id: string;
  /** For its dark appearance, or its light one. */
  dark: boolean;
  /** The length of the theme stylesheet they were derived from, so a
   *  hand-edited file doesn't get the old colours on its first frame. */
  sourceLength: number;
  /** The stylesheet applyThemeChrome applied. */
  css: string;
}

/** What Textus AI left in one file. */
export interface AiFileMark {
  /** Revisions waiting for the writer, there or still to place. */
  pending?: number;
  /** Made by it, waiting to be kept. */
  created?: boolean;
  /** Written straight in, its text before kept for the marks. */
  changed?: boolean;
}
