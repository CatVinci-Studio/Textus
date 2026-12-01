import { useEffect, useState } from "react";
import { isFarUrl } from "../platform/far-files";
import { follow, lookAgain, onDiskChanged } from "../platform/disk-changes";
import { createSubscribers } from "../utils/store";
import { parentDir, slashed } from "../utils/path";

/** The tree's folders that are open, each counted once per row showing it;
 *  what the disk watch follows. */
export class OpenFolders {
  private readonly counts = new Map<string, number>();
  private readonly listeners = createSubscribers();

  subscribe = this.listeners.subscribe;

  /** `path` is open; the returned function closes it again. */
  add = (path: string): (() => void) => {
    this.counts.set(path, (this.counts.get(path) ?? 0) + 1);
    this.listeners.publish();
    return () => {
      const n = (this.counts.get(path) ?? 1) - 1;
      if (n > 0) this.counts.set(path, n);
      else this.counts.delete(path);
      this.listeners.publish();
    };
  };

  list(): string[] {
    return [...this.counts.keys()];
  }
}

/** A path as compared: one spelling of a Windows drive and separator. */
const key = (p: string) =>
  slashed(p).replace(/^[a-z]:/, (d) => d.toUpperCase());

/** Of the open folders, the one each changed folder shows in: itself, or
 *  the nearest open one above it (a folder made there, a new one with
 *  files made in it). */
export function foldersShowing(
  open: readonly string[],
  changed: readonly string[],
): string[] {
  const byKey = new Map(open.map((dir) => [key(dir), dir]));
  const out = new Set<string>();
  for (const dir of changed)
    for (let at: string | null = key(dir); at; at = parentDir(at)) {
      const shown = byKey.get(at);
      if (shown) {
        out.add(shown);
        break;
      }
    }
  return [...out];
}

/**
 * The open folders read again as files change on disk: `refresh` with the
 * folders changed. The backend follows them (platform/disk-changes.ts) and
 * says what changed, whether another app or the app did it; where the
 * system can't report a change (a network drive, a phone) it looks itself.
 * Returns a count bumped when every open folder must be read again: the
 * system lost track. A far folder (a phone's pick, a plugin's), which the
 * backend never sees, is read again as the window comes to the front.
 */
export function useDiskWatch(
  open: OpenFolders,
  refresh: (...dirs: string[]) => void,
): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const following = follow();
    const tell = () => following.set({ dirs: open.list(), files: [] });
    const stopOpen = open.subscribe(tell);
    tell();
    const stopChanges = onDiskChanged(({ dirs, all }) => {
      if (all) {
        setCount((n) => n + 1);
        return;
      }
      const shown = foldersShowing(open.list(), dirs);
      if (shown.length) refresh(...shown);
    });
    const onFocus = () => {
      lookAgain();
      const far = open.list().filter(isFarUrl);
      if (far.length) refresh(...far);
    };
    window.addEventListener("focus", onFocus);
    return () => {
      stopOpen();
      stopChanges();
      following.stop();
      window.removeEventListener("focus", onFocus);
    };
  }, [open, refresh]);
  return count;
}
