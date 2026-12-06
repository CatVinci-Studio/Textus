import type { FileStore } from "./file-store";

/** What changed between two disks: the files to write and the paths gone. */
export function diskChanges(
  before: Readonly<Record<string, string>>,
  now: Readonly<Record<string, string>>,
): { put: Record<string, string>; remove: string[] } {
  const put: Record<string, string> = {};
  for (const [path, text] of Object.entries(now))
    if (before[path] !== text) put[path] = text;
  const remove = Object.keys(before).filter((path) => !(path in now));
  return { put, remove };
}

/**
 * Keeps a store in step with the in-memory disk the stand-in edits: each
 * flush writes only what changed since the last, one flush after another so
 * an older write never lands over a newer one.
 */
export function diskMirror(store: FileStore, disk: Record<string, string>) {
  let kept: Record<string, string> = { ...disk };
  let queue: Promise<void> = Promise.resolve();
  return {
    flush(): Promise<void> {
      const { put, remove } = diskChanges(kept, disk);
      if (!remove.length && !Object.keys(put).length) return queue;
      kept = { ...disk };
      queue = queue
        .then(() => store.apply(put, remove))
        // A refused write (private mode, a full disk) keeps the page working:
        // the files last for this visit only.
        .catch(() => {});
      return queue;
    },
  };
}
