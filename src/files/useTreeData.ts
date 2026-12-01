import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type RefObject,
} from "react";

import { useRevealAsked } from "./tree-reveal";
import { absoluteIn, isInside, parentDir } from "../utils/path";
import { FILE_CREATED_EVENT, FILE_WRITTEN_EVENT } from "../utils/events";
import { type SearchScope } from "./file-search";
import { useSettings } from "../prefs/SettingsContext";
import { migrateTreeHidden } from "../prefs/tree-hidden-migration";
import { getUiState } from "../storage/ui-state";
import { type TreeSort } from "./tree-shared";
import { OpenFolders, useDiskWatch } from "./useDiskWatch";
import { treeListings } from "./tree-listings";

/** What the file tree shows - its order, its filter, the folders' contents -
 *  and keeping it fresh as files change on disk, from plugins or elsewhere. */

function savedSort(): TreeSort {
  return getUiState("fileTreeSort") === "modified" ? "modified" : "name";
}

function savedScope(): SearchScope {
  return getUiState("fileSearchScope") === "documents" ? "documents" : "all";
}

/** What the tree shows: its sort, its scope (every file or documents), and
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
  base: string,
  root: string,
  treeRef: RefObject<HTMLElement | null>,
) {
  const [generation, setGeneration] = useState(0);
  const memory = useTreeMemory(root, generation, treeRef);
  const [sort, setSort] = useState<TreeSort>(savedSort);
  const [scope, setScope] = useState<SearchScope>(savedScope);
  const showHidden = useShowHidden();
  const [versions, reload] = useFolderCounts();
  const changes = useFolderChanges(base);
  const { collapsed, collapseAll } = useCollapseAll(versions);
  return {
    generation,
    setGeneration,
    sort,
    setSort,
    scope,
    setScope,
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
 *  app on disk, a plugin - and the folders open, which the disk watch
 *  follows. */
function useFolderChanges(base: string) {
  const [stale, refresh] = useFolderCounts();
  usePluginWrites(base, refresh);
  const [openFolders] = useState(() => new OpenFolders());
  const refreshed = useDiskWatch(openFolders, refresh);
  return { stale, refresh, refreshed, openFolders };
}

function bump(counts: Record<string, number>, dirs: string[]) {
  const next = { ...counts };
  for (const dir of dirs) next[dir] = (next[dir] ?? 0) + 1;
  return next;
}

/** What a plugin wrote, moved or trashed, and a picture the app saved,
 *  shows in the folders it touched,
 *  read again together a moment later. `base` is the opened folder, which a
 *  plugin's relative paths are in. */
function usePluginWrites(base: string, refresh: (...dirs: string[]) => void) {
  useEffect(() => {
    const dirs = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onWritten = (e: Event) => {
      const path = (e as CustomEvent<unknown>).detail;
      if (typeof path !== "string") return;
      const full = absoluteIn(base, path);
      for (
        let dir = parentDir(full);
        dir && (dir === base || isInside(dir, base));
        dir = parentDir(dir)
      )
        dirs.add(dir);
      clearTimeout(timer);
      timer = setTimeout(() => {
        refresh(...dirs);
        dirs.clear();
      }, 150);
    };
    window.addEventListener(FILE_WRITTEN_EVENT, onWritten);
    window.addEventListener(FILE_CREATED_EVENT, onWritten);
    return () => {
      window.removeEventListener(FILE_WRITTEN_EVENT, onWritten);
      window.removeEventListener(FILE_CREATED_EVENT, onWritten);
      clearTimeout(timer);
    };
  }, [base, refresh]);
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
