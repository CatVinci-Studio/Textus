import { currentStrings } from "../../platform/i18n/current";
import { fill } from "../../platform/i18n/fill";
import type { Strings } from "../../platform/i18n/strings";
import type { DirEntryInfo, Unreadable } from "../../platform/bindings/files";
import { fs } from "../../platform/ipc";
import { explainError } from "../../platform/utils/error-explain";
import { isInside } from "../../platform/utils/path";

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
  /** Why, when the backend could tell: the drive gone, the drive not
   *  answering, the folder itself gone. */
  why?: Unreadable;
  /** What it was read for (TreeNodes' listing key); "" once folded, as
   *  nothing watches it then. */
  key: string;
}

/** What the tree says of a folder it can't read: the drive gone, the
 *  drive not answering or the folder gone, when the backend could tell;
 *  else the error itself. */
export function unreadableText(listing: Listing, t: Strings): string {
  switch (listing.why?.kind) {
    case "driveGone":
      return fill(t.treeDriveGone, { name: listing.why.drive });
    case "notResponding":
      return t.treeDriveNotResponding;
    case "folderGone":
      return t.treeFolderGone;
    default:
      return listing.failed ?? "";
  }
}

/** What one folder's read gave: its entries, or the failure. */
type ListResult =
  { entries: DirEntryInfo[] } | { error: unknown; why?: Unreadable | null };

/** How a batch is read: `times`, with each entry's modification time,
 *  which costs a stat per entry. */
interface ListHow {
  times: boolean;
}

/** Reads `paths` as `how` says, each answer going to `each` as it comes. */
export type Lister = (
  paths: string[],
  how: ListHow,
  each: (path: string, result: ListResult) => void,
) => Promise<void>;

/** Ends the key of a listing read with its entries' times. */
const TIMED = "|times";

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
const together: Lister = (paths, how, each) =>
  fs.listDirs(paths, how, ({ path, entries, error, why }) =>
    each(path, entries ? { entries } : { error: error ?? "", why }),
  );

export class TreeListings {
  private readonly listings = new Map<string, Listing>();
  /** The read under way for each folder: a newer one makes an older
   *  answer void. */
  private readonly flying = new Map<string, { key: string }>();
  private queued = new Map<string, string>();
  private readonly listeners = new Map<string, Set<() => void>>();
  /** Asked when each folder's next answer comes: whether it lists a path. */
  private readonly answered = new Map<string, Set<() => void>>();
  /** Rows being revealed: drawn wherever they are in their folder. */
  private readonly revealing = new Set<string>();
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
   *  together with every folder wanted in the same tick. `times`: its
   *  entries' modification times wanted too (the sort by date). */
  want(path: string, base: string, times = false): void {
    this.wantKey(path, times ? `${base}${TIMED}` : base);
  }

  private wantKey(path: string, key: string): void {
    // One that failed is read again whenever it is wanted: its folder
    // shown again (a share back) must not show the old failure.
    const was = this.listings.get(path);
    if (was?.key === key && !was.failed) return;
    if (this.queued.get(path) === key) return;
    if (this.flying.get(path)?.key === key) return;
    if (!this.queued.size) queueMicrotask(() => void this.flush());
    this.queued.set(path, key);
  }

  /** Whether `dir`'s entries list `path`: at once when the kept answer
   *  does, else by the folder's next answer (a row just made is listed by
   *  the read its change brings), asked for now when no read is on its
   *  way. No clock: the folder's answer ends the wait; `stop` gives it up. */
  whenListed(
    dir: string,
    path: string,
  ): { listed: Promise<boolean>; stop: () => void } {
    const lists = () =>
      !this.listings.get(dir)?.failed &&
      (this.listings.get(dir)?.entries ?? []).some((e) => e.path === path);
    if (lists()) return { listed: Promise.resolve(true), stop: () => {} };
    let told = () => {};
    const listed = new Promise<boolean>((answer) => {
      told = () => answer(lists());
    });
    let set = this.answered.get(dir);
    if (!set) this.answered.set(dir, (set = new Set()));
    set.add(told);
    if (!this.flying.has(dir) && !this.queued.has(dir)) {
      if (!this.queued.size) queueMicrotask(() => void this.flush());
      this.queued.set(dir, this.listings.get(dir)?.key ?? "");
    }
    const stop = () => {
      set.delete(told);
      if (!set.size && this.answered.get(dir) === set)
        this.answered.delete(dir);
    };
    return { listed, stop };
  }

  /** `path`'s row drawn wherever it is in its folder until the returned
   *  function lets it go: a row being revealed. */
  reveal(dir: string, path: string): () => void {
    this.revealing.add(path);
    const redraw = () => {
      for (const listener of [...(this.listeners.get(dir) ?? [])]) listener();
    };
    redraw();
    return () => {
      if (this.revealing.delete(path)) redraw();
    };
  }

  /** Whether `path`'s row is being revealed. */
  isRevealing = (path: string): boolean => this.revealing.has(path);

  /** Read again now, whatever it was read for: Try Again. */
  retry(path: string, base: string, times = false): void {
    this.fold(path);
    this.want(path, base, times);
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
            // What was read before is kept, unshown, to keep the rows'
            // identities once it reads again.
            {
              key,
              entries: was?.entries ?? [],
              failed: explainError(result.error, currentStrings()),
              ...(result.why && { why: result.why }),
            },
      );
      this.evict();
      for (const listener of [...(this.listeners.get(path) ?? [])]) listener();
      const waiting = this.answered.get(path);
      this.answered.delete(path);
      for (const told of waiting ?? []) told();
    };
    const timed = [...batch].filter(([, key]) => key.endsWith(TIMED));
    const plain = [...batch].filter(([, key]) => !key.endsWith(TIMED));
    const read = async (paths: string[], times: boolean) => {
      if (!paths.length) return;
      try {
        await this.lister(paths, { times }, answer);
      } catch (error) {
        // The call itself failed: each folder still waiting says so.
        for (const path of paths) answer(path, { error });
      }
    };
    await Promise.all([
      read(
        plain.map(([path]) => path),
        false,
      ),
      read(
        timed.map(([path]) => path),
        true,
      ),
    ]);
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
