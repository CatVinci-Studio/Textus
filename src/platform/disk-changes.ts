import { listen } from "@tauri-apps/api/event";
import type { DiskChanged } from "./bindings/files";
import { isFarUrl } from "./far-files";
import { command } from "./ipc-call";
import { inBrowser } from "./runtime";
import { createSubscribers } from "../utils/store";
import { isWithin } from "../utils/path";

/**
 * What changed on disk, from the backend's one owner of it
 * (src-tauri/src/disk/hub.rs): the window says what it follows - the
 * tree's open folders, its tabs' files - and hears what changed there, by
 * another app or by the app itself anywhere (a save, a plugin's write, a
 * move, the Trash), each file with its new version and the window whose
 * write it was. The window keeps no timer: what the system can't report
 * the backend looks at itself.
 */

export type { DiskChanged };

interface Followed {
  dirs: readonly string[];
  files: readonly string[];
  /** Folders followed whole: an entry anywhere under them. */
  trees?: readonly string[];
}

const followers = new Set<{ now: Followed }>();
let sending = false;
let again = false;
let queued = false;

/** The union of what this window's parts follow, sent one call at a time:
 *  the backend takes the last call as the set, so calls never overtake. */
function send(): void {
  if (sending) {
    again = true;
    return;
  }
  sending = true;
  const dirs = new Set<string>();
  const files = new Set<string>();
  const trees = new Set<string>();
  for (const { now } of followers) {
    now.dirs.forEach((dir) => dirs.add(dir));
    now.files.forEach((file) => files.add(file));
    now.trees?.forEach((tree) => trees.add(tree));
  }
  // A phone's picks and a plugin's paths are no paths the backend knows.
  const near = (paths: Set<string>) => [...paths].filter((p) => !isFarUrl(p));
  void command("disk_follow", near(dirs), near(files), near(trees))
    .catch(() => {})
    .finally(() => {
      sending = false;
      if (!again) return;
      again = false;
      send();
    });
}

/** What changed in this window's parts in one tick goes in one call. */
function soon(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    send();
  });
}

/** Follows `dirs` and `files` for a part of the window; `set` changes
 *  what, `stop` lets it all go. */
export function follow(first: Followed = { dirs: [], files: [] }) {
  const me = { now: first };
  followers.add(me);
  soon();
  return {
    set(next: Followed) {
      me.now = next;
      soon();
    },
    stop() {
      followers.delete(me);
      soon();
    },
  };
}

/** Every change the backend tells of (to every window), heard while
 *  anything in this window listens. */
const listeners = createSubscribers<[DiskChanged]>(() => {
  if (inBrowser) return () => {};
  // No backend to hear (a unit test): heard from the far folders alone.
  const heard = listen<DiskChanged>("disk-changed", ({ payload }) =>
    listeners.publish(payload),
  ).catch(() => () => {});
  return () => void heard.then((stop) => stop());
});

/** Hears every change the backend tells of, and the far folders' own. */
export const onDiskChanged = listeners.subscribe;

/** A change in a far folder (a phone's pick, a plugin's provider), which
 *  the backend never sees: told here as the backend tells its own. */
export function farChanged(changed: DiskChanged): void {
  listeners.publish(changed);
}

/** Whether `changed` can have made or taken away a file under `root`
 *  (`trees` names a window's open folder): what lists the folder's files
 *  is out of date. */
export function entriesChangedUnder(
  changed: DiskChanged,
  root: string,
): boolean {
  const under = (path: string) => isWithin(path, root);
  return (
    changed.all ||
    changed.trees.some(under) ||
    changed.dirs.some(under) ||
    changed.files.some((f) => f.state.kind === "gone" && under(f.path))
  );
}

/** The window's open folder is followed whole: what indexes it hears of
 *  an entry made or gone anywhere under it. */
let openTree: ReturnType<typeof follow> | null = null;
export function followOpenFolder(folder: string | null): void {
  openTree ??= follow();
  openTree.set({ dirs: [], files: [], trees: folder ? [folder] : [] });
}

/** The backend looks again now at what this window follows (it came to
 *  the front, a tab came forward); what differs comes as any change. */
export function lookAgain(): void {
  void command("disk_look_again").catch(() => {});
}
