import { useLatestCallback } from "../../platform/utils/hooks/useLatest";
import { type MouseEvent as ReactMouseEvent } from "react";
import {
  ChevronIcon,
  CloseIcon,
  NewDocumentIcon,
  NewFolderIcon,
  ProjectIcon,
  RefreshIcon,
  SortIcon,
} from "../../ui/controls/icons";

import { useSettings } from "../../platform/prefs/SettingsContext";
import { exists } from "./file-undo";
import { isFarUrl } from "../../platform/far-files";
import { folderName, parentDir } from "../../platform/utils/path";
import { canOpenFolder, isMobileApp } from "../../platform/capabilities";
import { ContextMenu } from "../../ui/controls/ContextMenu";
import { Presence } from "../../ui/motion/usePresence";
import { Tooltip } from "../../ui/controls/Tooltip";
import { setUiState } from "../../platform/storage/ui-state";
import {
  TreeContext,
  TreeRowActionsContext,
  type TreeSort,
} from "./tree-shared";
import { useTreeContexts } from "./useTreeContexts";
import { useTreeDrops } from "./useTreeDrops";
import { DirNode } from "./TreeNodes";
import "./FileTree.css";
import { isWithin } from "../../platform/utils/path";
import type { FileOpenHow } from "./tree-shared";
import { useTreeView } from "./useTreeData";
import { SEARCH_SCOPES, type SearchScope } from "./file-search";
import type { Strings } from "../../platform/i18n/strings";
import { useRowMenu } from "./useRowMenu";
import { collapseAllItem } from "./useTreeCommands";
import { useTreeEdits } from "./useTreeEdits";
import { RenameProvider } from "./useRename";
import { TreeSelectionContext, useTreeSelection } from "./tree-selection";

interface FileTreeProps {
  /** Where the tree is rooted. With no folder opened, the toolbar's parent
   *  folder and Show Only This Folder move it through `onRootChange`,
   *  without touching the open document; an opened folder stays whole. */
  root: string;
  onRootChange: (path: string) => void;
  /** A folder to bring into view (a plugin's showFolder). */
  reveal?: string | null;
  /** The folder opened with File > Open Folder…, or null. The tree stays
   *  inside it, and the search covers all of it. */
  folder: string | null;
  activePath: string | null;
  /** How it opens: a tab of its own unless `how` says to look (a click,
   *  the preview tab) or Open to the Side. */
  onFileSelect: (path: string, how?: FileOpenHow) => void;
  /** Opens the folder the tree shows as the window's folder; desktop only. */
  onOpenAsFolder?: (path: string) => void;
  /** File > Close Folder. */
  onCloseFolder: () => void;
  /** A file or folder was dragged into another folder: open tabs follow
   *  it to its new path. */
  onEntryMoved: (from: string, to: string) => void;
}

/** Each filter's name in the tree's menu. */
const SCOPE_LABELS = {
  all: "treeSearchScopeAll",
  documents: "treeSearchScopeDocuments",
  markdown: "treeSearchScopeMarkdown",
} as const satisfies Record<SearchScope, keyof Strings>;

/** A value that changes whenever a folder of the tree is read again. */
const rereadOf = (view: {
  versions: object;
  stale: object;
  refreshed: number;
}) =>
  `${Object.values(view.versions).join()}|${Object.values(view.stale).join()}|${view.refreshed}`;

export function FileTree({
  root,
  onRootChange,
  reveal = null,
  folder,
  activePath,
  onFileSelect,
  onOpenAsFolder,
  onCloseFolder,
  onEntryMoved,
}: FileTreeProps) {
  const { t, setSettings } = useSettings();
  const { treeRef, onTreeKey, selection, picking, onRowPick } =
    useTreeSelection(root, activePath);
  const view = useTreeView(root, treeRef);
  const { generation, setGeneration } = view;
  const { sort, setSort, scope, setScope, versions, reload } = view;
  const { showHidden } = view;
  // Not on a phone: above Documents is the app's private container, and above
  // a picked folder is outside what the user granted. Not above an
  // opened folder either: that is the edge of what the user opened.
  const parent = isMobileApp || root === folder ? null : parentDir(root);
  // One handler for the tree's life: a row redraws only when it changes.
  const select = useLatestCallback(onFileSelect);
  const desktop = !isMobileApp && canOpenFolder;
  const edits = useTreeEdits({
    treeRef,
    folder: folder ?? root,
    t,
    reload,
    onFileSelect: select,
    onEntryMoved,
    selection,
    reread: rereadOf(view),
  });
  const { fileUndo, draft, setDraft, finishDraft } = edits;

  const { menu, setMenu, onRowMenu, openRowMenu, onCommandKey } = useRowMenu({
    root,
    linkBase: folder ?? root,
    t,
    reload,
    onFileSelect: select,
    setDraft,
    onEnter: folder ? null : onRootChange,
    selection,
    fileUndo,
    rename: edits.startRename,
    treeRef,
    transfer: edits.transfer,
    onCollapseAll: view.collapseAll,
  });
  const { drag, onRowPointerDown, into } = useTreeDrops({
    treeRef,
    folder,
    reload,
    selection,
    onHeld: openRowMenu,
    fileUndo,
    transfer: edits.transfer,
  });
  const { rowActions, shared } = useTreeContexts({
    sort,
    scope,
    showHidden,
    versions,
    stale: view.stale,
    refreshed: view.refreshed,
    openFolders: view.openFolders,
    openMemory: view.openMemory,
    session: view.session,
    collapsed: view.collapsed,
    dropInto: into,
    desktop,
    onRowMenu,
    onRowPointerDown,
    onRowPick,
    draft,
    finishDraft,
    newDocumentLabel: t.menuNewFile,
    setDraft,
    root,
    reveal,
  });

  // The toolbar's New: in the folder last clicked, as the row's menu does;
  // at the root once that folder is gone (renamed, moved, trashed).
  const newEntry = async (kind: "document" | "folder") => {
    const dir = selection.newEntryDir(root, activePath);
    const there = dir === root || isFarUrl(dir) || (await exists(dir));
    setDraft({ dir: there ? dir : root, kind });
  };

  const openSortMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const pick = (next: TreeSort) => () => {
      setSort(next);
      setUiState("fileTreeSort", next);
    };
    setMenu({
      x: box.left,
      y: box.bottom + 2,
      items: [
        {
          label: t.treeSortName,
          checked: sort === "name",
          onSelect: pick("name"),
        },
        {
          label: t.treeSortModified,
          checked: sort === "modified",
          onSelect: pick("modified"),
        },
        "separator",
        // What the tree and the file search list: every file, documents
        // or Markdown, and folders.
        ...SEARCH_SCOPES.map((next) => ({
          label: t[SCOPE_LABELS[next]],
          checked: scope === next,
          onSelect: () => setScope(next),
        })),
        "separator",
        {
          label: t.treeShowHidden,
          checked: showHidden,
          onSelect: () => setSettings({ showHiddenFiles: !showHidden }),
        },
        "separator",
        collapseAllItem(t, view.collapseAll),
      ],
    });
  };

  return (
    <TreeContext.Provider value={shared}>
      <TreeRowActionsContext.Provider value={rowActions}>
        <TreeSelectionContext.Provider value={selection}>
          <RenameProvider value={edits.renameShared}>
            <div
              className={`file-tree${drag ? " file-tree-dragging" : ""}${picking ? " file-tree-picking" : ""}`}
            >
              <div className="tree-main">
                <div className="tree-toolbar">
                  {/* The way up is the parent folder, by name: an arrow alone read
              as "collapse" or "scroll up". */}
                  {parent && (
                    <>
                      <Tooltip text={t.treeParentFolder}>
                        <button
                          type="button"
                          className="tree-crumb"
                          onClick={() => onRootChange(parent)}
                          aria-label={`${t.treeParentFolder}: ${folderName(parent)}`}
                        >
                          <ChevronIcon className="tree-crumb-back" />
                          <span className="tx-truncate tree-crumb-name">
                            {folderName(parent)}
                          </span>
                        </button>
                      </Tooltip>
                      <span className="tree-crumb-sep" aria-hidden="true">
                        /
                      </span>
                    </>
                  )}
                  <span className="tx-truncate tree-root-label" title={root}>
                    {folderName(root)}
                  </span>
                  {desktop && (
                    <>
                      <Tooltip text={t.menuNewFile}>
                        <button
                          type="button"
                          className="tx-icon-button tree-tool"
                          aria-label={t.menuNewFile}
                          onClick={() => void newEntry("document")}
                        >
                          <NewDocumentIcon />
                        </button>
                      </Tooltip>
                      <Tooltip text={t.treeNewFolder}>
                        <button
                          type="button"
                          className="tx-icon-button tree-tool"
                          aria-label={t.treeNewFolder}
                          onClick={() => void newEntry("folder")}
                        >
                          <NewFolderIcon />
                        </button>
                      </Tooltip>
                    </>
                  )}
                  <Tooltip text={t.treeSort}>
                    <button
                      type="button"
                      className="tx-icon-button tree-tool"
                      aria-label={t.treeSort}
                      aria-haspopup="menu"
                      onClick={openSortMenu}
                    >
                      <SortIcon />
                    </button>
                  </Tooltip>
                  {folder && (
                    <Tooltip text={t.menuCloseFolder}>
                      <button
                        type="button"
                        className="tx-icon-button tree-tool"
                        onClick={onCloseFolder}
                        aria-label={t.menuCloseFolder}
                      >
                        <CloseIcon />
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip text={t.treeRefresh}>
                    <button
                      type="button"
                      className="tx-icon-button tree-tool"
                      onClick={() => setGeneration((g) => g + 1)}
                      aria-label={t.treeRefresh}
                    >
                      <RefreshIcon />
                    </button>
                  </Tooltip>
                  {/* The tree following the document's folder: one button opens
                it as the folder, its tip saying whose folder it is. Last, so
                the tools coming on hover come in before it and it stays where
                it is under the pointer. */}
                  {!folder && onOpenAsFolder && (
                    <Tooltip
                      text={t.treeOpenAsFolder}
                      description={
                        activePath && isWithin(activePath, root)
                          ? t.treeDocumentFolder
                          : null
                      }
                    >
                      <button
                        type="button"
                        className="tx-icon-button tree-tool tree-tool-kept"
                        aria-label={t.treeOpenAsFolder}
                        onClick={() => onOpenAsFolder(root)}
                      >
                        <ProjectIcon />
                      </button>
                    </Tooltip>
                  )}
                </div>
                <div
                  ref={treeRef}
                  role="tree"
                  aria-label={t.treeTab}
                  className={`tree-body${into === root ? " tx-drop-into" : ""}`}
                  data-drop-dir={root}
                  onKeyDown={(e) => {
                    if (!onCommandKey(e)) onTreeKey(e);
                  }}
                  onContextMenu={
                    desktop ? (e) => onRowMenu(e, root, true) : undefined
                  }
                  // Double-click on the blank below the rows: a new document there.
                  onDoubleClick={
                    desktop
                      ? (e) => {
                          if (!(e.target as HTMLElement).closest(".tree-row"))
                            setDraft({ dir: root, kind: "document" });
                        }
                      : undefined
                  }
                >
                  <DirNode
                    key={`${root}\n${generation}`}
                    path={root}
                    depth={0}
                    activePath={activePath}
                    onFileSelect={select}
                  />
                </div>
              </div>
              <Presence show={menu !== null}>
                {menu && (
                  <ContextMenu
                    x={menu.x}
                    y={menu.y}
                    items={menu.items}
                    title={menu.title}
                    onClose={() => setMenu(null)}
                  />
                )}
              </Presence>
            </div>
          </RenameProvider>
        </TreeSelectionContext.Provider>
      </TreeRowActionsContext.Provider>
    </TreeContext.Provider>
  );
}
