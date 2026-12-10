import { fill } from "../../platform/i18n/fill";
import {
  createContext,
  useContext,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { SearchScope } from "./file-search";
import type { OpenFolders } from "./useDiskWatch";
import type { Trashing } from "./file-undo";
import type { Strings } from "../../platform/i18n/strings";
import { isInside, isWithin, parentDir } from "../../platform/utils/path";
import { explainError } from "../../platform/utils/error-explain";
import { isError } from "../../platform/utils/error-text";
import { fs } from "../../platform/ipc";
import { canTrashFiles } from "../../platform/capabilities";
import { farEntries } from "../../platform/far-files";
import { emitPluginEvent } from "../plugins/app-bridge";
import { ENTRY_TRASHED_EVENT, sendAppEvent } from "../../platform/utils/events";

// What the file tree and its rows share.

/** The tree's order: by name, folders first, or newest first. */
export type TreeSort = "name" | "modified";

/** What every row of the tree reads: the order and the filter, which
 *  folders to read again, and the desktop's right-click menu and drag. */
export interface TreeShared {
  sort: TreeSort;
  scope: SearchScope;
  /** Hidden files shown too: a dot's, or Windows marked hidden. */
  showHidden: boolean;
  /** Bumped per folder after something was made in it or moved in or out:
   *  that folder reads its entries again and opens. */
  versions: Record<string, number>;
  /** Bumped per folder when something else changed it (a plugin's write):
   *  it reads its entries again if open, and stays as it is. */
  stale: Record<string, number>;
  /** Bumped when every open folder must be read again: the disk watch
   *  lost track, or, where nothing watches, the window came to the front. */
  refreshed: number;
  /** Where each open folder says so, for the disk watch to follow. */
  openFolders: OpenFolders;
  /** The folders open below the root, remembered while the tree is not
   *  shown (tree-listings.ts). */
  openMemory: Set<string>;
  /** A new one each time the tree is shown or Refreshed: every listing is
   *  read again, as nothing watched the folders meanwhile. */
  session: string;
  /** A new one at each Collapse All, every folder below the root folding:
   *  the folders' `versions` then, below which a folder drawn later
   *  stays folded. */
  collapsed: Readonly<Record<string, number>>;
  dropInto: string | null;
  /** A right-click (a computer's, or an iPad's trackpad). */
  onRowMenu:
    ((e: ReactMouseEvent, path: string, isDir: boolean) => void) | null;
  /** A press: a mouse's drag, or a finger held still to lift the row and
   *  drag it, or let go in place for its menu. */
  onRowPointerDown:
    | ((
        e: ReactPointerEvent,
        path: string,
        name: string,
        isDir: boolean,
      ) => void)
    | null;
  /** A click on a row, which a ⌘/Ctrl or Shift makes a pick of several
   *  rows (tree-selection.ts): true when it was one. Desktop only. */
  onRowPick: ((e: ReactMouseEvent, path: string) => boolean) | null;
  /** A new document or folder being named in place, in `dir`. */
  draft: TreeDraft | null;
  /** Its name, or null when it was given up; answers why the name can't
   *  be (a taken one), else null. `byKey`: ended with a key, the keyboard
   *  staying in the tree. */
  finishDraft: (name: string | null, byKey: boolean) => Promise<string | null>;
  /** An empty folder's one button: a new document named in place there,
   *  with its label. Null where documents aren't made here. */
  newDocument: { label: string; start: () => void } | null;
  /** A folder to bring into view: it and those above it open. */
  reveal: string | null;
}

export interface TreeDraft {
  dir: string;
  kind: "document" | "folder";
}

export const TreeContext = createContext<TreeShared | null>(null);

/** What a file's row reads: the actions alone, which keep while the
 *  folders are read again, so a re-read doesn't draw every row. */
export type TreeRowActions = Pick<
  TreeShared,
  "onRowMenu" | "onRowPointerDown" | "onRowPick"
>;

export const TreeRowActionsContext = createContext<TreeRowActions | null>(null);

export function useTreeRowActions(): TreeRowActions {
  const actions = useContext(TreeRowActionsContext);
  if (!actions) throw new Error("FileTree rows render inside a FileTree");
  return actions;
}

export function useTree(): TreeShared {
  const shared = useContext(TreeContext);
  if (!shared) throw new Error("FileTree rows render inside a FileTree");
  return shared;
}

/** Where a move is allowed: not where it already is, and a folder not
 *  into itself or below it. */
export function canMoveInto(
  path: string,
  isDir: boolean,
  into: string,
): boolean {
  if (parentDir(path) === into) return false;
  if (isDir && (into === path || isInside(into, path))) return false;
  return true;
}

/** Whether rows can go into `dir`: a copy may go beside itself, neither
 *  into itself. */
export const canTakeInto = (
  rows: readonly { path: string; isDir: boolean }[],
  dir: string,
  copy: boolean,
) =>
  rows.every((row) =>
    copy
      ? !(row.isDir && isWithin(dir, row.path))
      : canMoveInto(row.path, row.isDir, dir),
  );

/** The folder something let go at (x, y) over the tree `tree` goes into:
 *  a folder's row, a file's row's folder, the tree's own on its blank;
 *  null off the tree. `box`: the tree's box, if measured already. */
export function dropDirAt(
  tree: HTMLElement | null,
  x: number,
  y: number,
  box: DOMRect | null = tree?.getBoundingClientRect() ?? null,
): string | null {
  if (!tree || !box) return null;
  if (x < box.left || x > box.right || y < box.top || y > box.bottom)
    return null;
  const el = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-drop-dir]");
  return el && tree.contains(el) ? (el.dataset.dropDir ?? null) : null;
}

/** Whether `path` goes to a Trash; one in a phone's or a remote folder is
 *  deleted for good. */
export const trashable = (path: string) => canTrashFiles && !farEntries(path);

/** `paths` to the Trash from the tree (`forGood`: deleted), in turn up to
 *  one that fails: their folders read again, their open tabs let go
 *  (useDocumentActions), plugins told. */
export async function trashFromTree(
  paths: readonly string[],
  root: string,
  reload: (...dirs: string[]) => void,
  forGood = false,
): Promise<Trashing> {
  const done = await fs.trashEntries(paths, root, forGood);
  const went = paths.slice(0, done.places.length);
  if (went.length) reload(...went.map((path) => parentDir(path) ?? root));
  for (const path of went) {
    sendAppEvent(ENTRY_TRASHED_EVENT, path);
    emitPluginEvent("fileDelete", { path });
  }
  return done;
}

/** The backend's refusal in the user's words. */
export function failureText(t: Strings, err: unknown, name: string): string {
  if (isError(err, "exists")) return fill(t.treeNameTaken, { name });
  return fill(t.treeActionFailed, { reason: explainError(err, t) });
}

/** How a file chosen in the sidebar opens: to look (a click, the preview
 *  tab), beside the one in front, or (none) in a tab of its own. */
export type FileOpenHow = "preview" | "beside";

/** Where a folder search's hit opens its document: its line, from 0, and
 *  the words found there, to be marked. */
export interface SearchHitPlace {
  line: number;
  found: string;
}
