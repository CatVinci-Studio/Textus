import { currentStrings } from "../i18n/current";
import type { DirEntryInfo } from "../platform/bindings/files";
import { fs } from "../platform/ipc";
import { explainError } from "../utils/error-explain";
import { isInside } from "../utils/path";

/**
 * The file tree's folder listings, kept for the window's life rather than
 * the tree's: closing the sidebar or showing another panel unmounts the
 * tree, and on a slow drive reading every open folder again before drawing
 * anything is the wait users see. A folder draws what was last read at
 * once and is read again behind it; the folders wanted in one tick are
 * read together.
 */

/** A folder's entries as last read, or why they couldn't be. */
export interface Listing {
  entries: DirEntryInfo[];
  /** Why it couldn't be read, in the UI's language. */
  failed?: string;
  /** What it was read for (TreeNodes' listing key); "" once folded, as
   *  nothing watches it then. */
  key: string;
}

/** What one folder's read gave: its entries, or the failure. */
type ListResult = { entries: DirEntryInfo[] } | { error: unknown };

/** Reads `paths`, each answer going to `each` as it comes. */
export type Lister = (
  paths: string[],
  each: (path: string, result: ListResult) => void,
) => Promise<void>;

/** Listings kept for folders no row shows now; the oldest go first. */
const KEPT = 400;

/** `next`, keeping each entry of `was` that is unchanged, and `was` itself
 *  when none changed: a folder read again draws none of its rows again. */
function keptEntries(
  was: DirEntryInfo[] | undefined,
  next: DirEntryInfo[],
): DirEntryInfo[] {
  if (!was) return next;
  const known = new Map(was.map((e) => [e.path, e]));
  const same = (a: DirEntryInfo, b: DirEntryInfo) =>
    (Object.keys(b) as (keyof DirEntryInfo)[]).every((k) => a[k] === b[k]);
  let changed = was.length !== next.length;
  const kept = next.map((entry, i) => {
    const old = known.get(entry.path);
    if (old && same(old, entry)) {
      if (was[i] !== old) changed = true;
      return old;
    }
    changed = true;
    return entry;
  });
  return changed ? kept : was;
}

/** Through the backend, every folder of a batch in one call. */
const together: Lister = (paths, each) =>
  fs.listDirs(paths, ({ path, entries, error }) =>
    each(path, entries ? { entries } : { error: error ?? "" }),
  );

export class TreeListings {
  private readonly listings = new Map<string, Listing>();
  /** The read under way for each folder: a newer one makes an older
   *  answer void. */
  private readonly flying = new Map<string, { key: string }>();
  private queued = new Map<string, string>();
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly open = new Map<string, Set<string>>();
  private readonly scrolls = new Map<string, number>();

  constructor(private readonly lister: Lister = together) {}

  get = (path: string): Listing | undefined => this.listings.get(path);

  /** How many folders' listings are kept. */
  get size(): number {
    return this.listings.size;
  }

  subscribe = (path: string, listener: () => void): (() => void) => {
    let set = this.listeners.get(path);
    if (!set) this.listeners.set(path, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(path);
    };
  };

  /** `path` read for `key`, unless it already was or is being; read
   *  together with every folder wanted in the same tick. */
  want(path: string, key: string): void {
    if (this.listings.get(path)?.key === key) return;
    if (this.queued.get(path) === key) return;
    if (this.flying.get(path)?.key === key) return;
    if (!this.queued.size) queueMicrotask(() => void this.flush());
    this.queued.set(path, key);
  }

  /** Folded: no longer watched, so read again when it next opens. */
  fold(path: string): void {
    const was = this.listings.get(path);
    if (was?.key) this.listings.set(path, { ...was, key: "" });
  }

  /** The folders open below `root` when the tree last showed it. */
  openIn(root: string): Set<string> {
    let set = this.open.get(root);
    if (!set) this.open.set(root, (set = new Set()));
    return set;
  }

  /** Where the tree of `root` was scrolled to. */
  scrollOf = (root: string): number => this.scrolls.get(root) ?? 0;
  keepScroll = (root: string, top: number): void => {
    this.scrolls.set(root, top);
  };

  private async flush(): Promise<void> {
    const batch = this.queued;
    this.queued = new Map();
    const tokens = new Map<string, { key: string }>();
    for (const [path, key] of batch) {
      const token = { key };
      tokens.set(path, token);
      this.flying.set(path, token);
    }
    const answer = (path: string, result: ListResult) => {
      const token = tokens.get(path);
      if (!token || this.flying.get(path) !== token) return;
      this.flying.delete(path);
      const { key } = token;
      const was = this.listings.get(path);
      this.listings.delete(path);
      this.listings.set(
        path,
        "entries" in result
          ? { key, entries: keptEntries(was?.entries, result.entries) }
          : // Unreadable (permissions, vanished, a share gone): said so,
            // not shown empty with a New Document that would fail too.
            {
              key,
              entries: [],
              failed: explainError(result.error, currentStrings()),
            },
      );
      this.evict();
      for (const listener of [...(this.listeners.get(path) ?? [])]) listener();
    };
    try {
      await this.lister([...batch.keys()], answer);
    } catch (error) {
      // The call itself failed: each folder still waiting says so.
      for (const path of tokens.keys()) answer(path, { error });
    }
  }

  /** Down to KEPT listings beyond those a row shows, the oldest first. */
  private evict(): void {
    let over = this.listings.size - KEPT - this.listeners.size;
    for (const path of this.listings.keys()) {
      if (over <= 0) return;
      if (this.listeners.has(path)) continue;
      this.listings.delete(path);
      over--;
    }
  }
}

/** `path` and every folder inside it, forgotten as open: a folder folded
 *  opens again with its folders folded, as it always has. */
export function forgetOpen(open: Set<string>, path: string): void {
  open.delete(path);
  for (const dir of [...open]) if (isInside(dir, path)) open.delete(dir);
}

/** The window's one tree's listings. */
export const treeListings = new TreeListings();
