import { onMemoryIdle } from "../../platform/utils/memory-idle";
import { fs } from "../../platform/ipc";
import {
  entriesChangedUnder,
  onDiskChanged,
} from "../../platform/disk-changes";

type FolderIndex = Awaited<ReturnType<typeof fs.indexFolder>>;

let last: { root: string; index: Promise<FolderIndex> } | null = null;
onMemoryIdle(() => (last = null));
// Kept until a file under it is made, moved or gone (the disk hub, which
// follows the open folder whole), never for a while; heard from the first
// index kept.
let hearing = false;
function hear(): void {
  if (hearing) return;
  hearing = true;
  onDiskChanged((changed) => {
    if (last && entriesChangedUnder(changed, last.root)) last = null;
  });
}

/**
 * The folder's files for the editor's completions (`[[`, a link's path): one
 * walk however many lists ask until a file under it comes or goes, the same
 * object each time, so what is built from it can be kept with it.
 * The other callers of `fs.indexFolder` walk it themselves: a plugin's
 * `files.find` and a move's link rewrite must see the files as they are
 * now, and the file search keeps its own index, read again when files change.
 */
export function folderIndex(root: string): Promise<FolderIndex> {
  hear();
  if (!last || last.root !== root) {
    const index = fs.indexFolder(root);
    last = { root, index };
    // A refusal (too broad, gone) is asked again next time, not kept.
    index.catch(() => {
      if (last?.index === index) last = null;
    });
  }
  return last.index;
}
