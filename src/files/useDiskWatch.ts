import { useEffect, useRef, useState } from "react";
import { fs } from "../platform/ipc";
import { isFarUrl } from "../platform/far-files";
import { isMobileApp } from "../platform/capabilities";
import { listenToThisWindow, unlistenAll } from "../platform/events";
import { createSubscribers } from "../utils/store";
import { treeListings } from "./tree-listings";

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

/** What the watch sends (src-tauri/src/commands/fs/watch.rs `DirsChanged`). */
interface DirsChanged {
  dirs: string[];
  all: boolean;
}

/** The watch's calls, numbered: growing across the page loading again, as
 *  the backend passes over one older than the last it had. */
let watchCalls = Date.now();

/** Open folders gathered this long before the watch is told. */
const SETTLE_MS = 50;
/** How often open folders nothing watches on this machine (a network
 *  drive) are read again while the window is in front: each is one folder
 *  read, kept rows unchanged. */
const UNWATCHED_EVERY_MS = 10_000;

/**
 * The open folders read again as other apps change them on disk: `refresh`
 * with the folders changed. Returns a count bumped when every open folder
 * must be read again: the system lost track, or where nothing watches (a
 * phone, a remote folder, a network drive, the system's limit reached), each
 * time the window comes back to the front, and for a folder on this
 * machine's file system every UNWATCHED_EVERY_MS while it is in front.
 */
export function useDiskWatch(
  open: OpenFolders,
  refresh: (...dirs: string[]) => void,
): number {
  const [count, setCount] = useState(0);
  const live = useRef(false);
  /** Some open folder is on this machine's file system, not a far one. */
  const near = useRef(false);
  useEffect(() => {
    // Every open folder read again; on coming to the front or losing
    // track, the ignore files above them too, which nothing watches (not
    // on the timed round: a few dozen stats on a share every ten seconds).
    const readAll = (recheck = true) => {
      if (recheck) treeListings.recheck();
      setCount((n) => n + 1);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asked = 0;
    const tell = () => {
      const dirs = open.list();
      const local = dirs.filter((dir) => !isFarUrl(dir));
      near.current = local.length > 0;
      const ask = ++asked;
      fs.watchFolders(local, ++watchCalls).then(
        (ok) => {
          if (ask === asked) live.current = ok && local.length === dirs.length;
        },
        () => {
          if (ask === asked) live.current = false;
        },
      );
    };
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(tell, SETTLE_MS);
    };
    const stopOpen = open.subscribe(changed);
    changed();
    const onFocus = () => {
      if (!live.current) readAll();
    };
    window.addEventListener("focus", onFocus);
    // A network drive: what other machines change is never reported.
    const poll = setInterval(() => {
      if (isMobileApp || live.current || !near.current) return;
      if (document.visibilityState === "visible" && document.hasFocus())
        readAll(false);
    }, UNWATCHED_EVERY_MS);
    const stopEvents = unlistenAll(
      listenToThisWindow<DirsChanged>("tree-dirs-changed", ({ payload }) => {
        if (payload.all) readAll();
        else if (payload.dirs.length) refresh(...payload.dirs);
      }),
    );
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      stopOpen();
      stopEvents();
      window.removeEventListener("focus", onFocus);
      live.current = false;
      void fs.watchFolders([], ++watchCalls).catch(() => {});
    };
  }, [open, refresh]);
  return count;
}
