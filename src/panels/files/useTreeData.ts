import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

import { useRevealAsked } from "./tree-reveal";
import {
  searchScope,
  setSearchScope,
  subscribeSearchScope,
} from "./file-search";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { migrateTreeHidden } from "../../platform/prefs/tree-hidden-migration";
import { getUiState } from "../../platform/storage/ui-state";
import { type TreeSort } from "./tree-shared";
import { OpenFolders, useDiskWatch } from "./useDiskWatch";
import { treeListings } from "./tree-listings";

/** What the file tree shows - its order, its filter, the folders' contents -
 *  and keeping it fresh as files change on disk, from plugins or elsewhere. */

function savedSort(): TreeSort {
  return getUiState("fileTreeSort") === "modified" ? "modified" : "name";
}

/** What the tree shows: its sort, its scope (every file, documents or
 *  Markdown, shared with the file search), and
 *  `generation`, bumped by Refresh to remount every node and re-index.
 *  `reload` re-reads only the folders named and opens them; `refresh`
 *  re-reads them as they are. */
/** A count per folder, bumped for the folders given. */
function useFolderCounts() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const bumpAll = useCallback((...dirs: string[]) => {
    setCounts((prev) => bump(prev, dirs));
  }, []);
  return [counts, bumpAll] as const;
}

/** Whether the tree lists dot names: a setting, so Settings and the tree's
 *  menu change the same value; a view state older builds kept comes along. */
function useShowHidden(): boolean {
  const { settings } = useSettings();
  useEffect(() => {
    void migrateTreeHidden();
  }, []);
  return settings.showHiddenFiles;
}

export function useTreeView(
  root: string,
  treeRef: RefObject<HTMLElement | null>,
) {
  const [generation, setGeneration] = useState(0);
  const memory = useTreeMemory(root, generation, treeRef);
  const [sort, setSort] = useState<TreeSort>(savedSort);
  const scope = useSyncExternalStore(subscribeSearchScope, searchScope);
  const showHidden = useShowHidden();
  const [versions, reload] = useFolderCounts();
  const changes = useFolderChanges();
  const { collapsed, collapseAll } = useCollapseAll(versions);
  return {
    generation,
    setGeneration,
    sort,
    setSort,
    scope,
    setScope: setSearchScope,
    showHidden,
    versions,
    reload,
    ...changes,
    collapsed,
    collapseAll,
    ...memory,
  };
}

/** Collapse All: every folder below the root folds, as `versions` stood. */
function useCollapseAll(versions: Record<string, number>) {
  const [collapsed, setCollapsed] = useState<Record<string, number>>({});
  const collapseAll = useCallback(
    () => setCollapsed({ ...versions }),
    [versions],
  );
  return { collapsed, collapseAll };
}

/** What changed the folders apart from the tree's own doing - another
 *  app on disk, a plugin, another window - and the folders open, which
 *  the backend follows (useDiskWatch). */
function useFolderChanges() {
  const [stale, refresh] = useFolderCounts();
  const [openFolders] = useState(() => new OpenFolders());
  const refreshed = useDiskWatch(openFolders, refresh);
  return { stale, refresh, refreshed, openFolders };
}

function bump(counts: Record<string, number>, dirs: string[]) {
  const next = { ...counts };
  for (const dir of dirs) next[dir] = (next[dir] ?? 0) + 1;
  return next;
}

/** Numbers each tree shown, for `session`. */
let shown = 0;

/** What the tree of `root` keeps while it is not shown: its open folders
 *  and where it was scrolled to, put back as it shows again. `session`
 *  changes each time it is shown or Refreshed (`generation`). */
function useTreeMemory(
  root: string,
  generation: number,
  treeRef: RefObject<HTMLElement | null>,
) {
  const [mount] = useState(() => ++shown);
  useLayoutEffect(() => {
    const scroller = treeRef.current?.closest<HTMLElement>(".sidebar-body");
    if (!scroller) return;
    scroller.scrollTop = treeListings.scrollOf(root);
    const keep = () => treeListings.keepScroll(root, scroller.scrollTop);
    scroller.addEventListener("scroll", keep, { passive: true });
    return () => scroller.removeEventListener("scroll", keep);
  }, [root, treeRef]);
  // Then a row asked for from outside (a tab's Reveal in File Tree).
  useRevealAsked(treeRef);
  return {
    session: `${mount}.${generation}`,
    openMemory: treeListings.openIn(root),
  };
}
