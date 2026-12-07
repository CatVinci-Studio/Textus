import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { isInside, parentDir } from "../../platform/utils/path";
import { treeListings, type Listing } from "./tree-listings";
import type { TreeShared } from "./tree-shared";

/** What a folder's listing is read for: read again when it changes. */
const listingKey = (tree: TreeShared, path: string) =>
  `${tree.session}:${tree.versions[path] ?? 0}:${tree.stale[path] ?? 0}:${tree.refreshed}`;

/** The folders below `root` that will be open: those remembered, and those
 *  on the way down to the open document or a folder asked to be shown. */
function foldersToOpen(
  root: string,
  remembered: ReadonlySet<string>,
  activePath: string | null,
  reveal: string | null,
): Set<string> {
  const dirs = new Set(remembered);
  const shown = [activePath && parentDir(activePath), reveal];
  for (const from of shown)
    for (let dir = from; dir && isInside(dir, root); dir = parentDir(dir))
      dirs.add(dir);
  return dirs;
}

/** A folder's listing from the window's store (tree-listings.ts): what was
 *  read last draws at once, read again behind it while the folder is open,
 *  and Try Again. The root also asks for the folders that will open below
 *  it, so they come together rather than one level after another. */
export function useFolderListing(
  tree: TreeShared,
  path: string,
  depth: number,
  open: boolean,
  activePath: string | null,
): { loaded: Listing | undefined; retry: () => void } {
  const listing = listingKey(tree, path);
  // Only the sort by date needs the times, a stat per entry on most disks.
  const timed = tree.sort === "modified";
  const loaded = useSyncExternalStore(
    (listener) => treeListings.subscribe(path, listener),
    () => treeListings.get(path),
  );
  useEffect(() => {
    if (open) treeListings.want(path, listing, timed);
    else treeListings.fold(path);
  }, [open, listing, path, timed]);
  const { session, openMemory, reveal } = tree;
  // Each folder's listing as the tree is now, not a reason to ask again.
  const keyOf = useEffectEvent((dir: string) => listingKey(tree, dir));
  useEffect(() => {
    if (depth > 0) return;
    for (const dir of foldersToOpen(path, openMemory, activePath, reveal))
      treeListings.want(dir, keyOf(dir), timed);
  }, [depth, path, session, openMemory, activePath, reveal, timed]);
  return {
    loaded,
    retry: () => treeListings.retry(path, listing, timed),
  };
}
