import { onMemoryIdle } from "../../platform/utils/memory-idle";
import { isNoteFile, noteStem } from "../../platform/utils/path";
import {
  addCompletionSource,
  type PanelItem,
} from "../../editor/extension-points";
import { folderIndex } from "./folder-index";
import type { IndexedFile } from "../../platform/ipc";
import {
  linkFiles,
  linkToTarget,
  type LinkStyle,
} from "../../editor/links/link-write";
import { linksAmong } from "../../editor/links/link-targets";
import { linkStyleAt } from "../../editor/links/link-style";
import { windowFolder } from "../../platform/window-folder";
import {
  entriesChangedUnder,
  onDiskChanged,
} from "../../platform/disk-changes";

/**
 * `[[` lists the folder's notes - the core's fallback, gone as soon as a
 * plugin (Two-way Links) completes `[[` itself.
 */

interface Notes {
  /** Root, the document and its link style: what the links depend on. */
  key: string;
  root: string;
  /** Without and with the "]]" already after the caret replaced. */
  lists: Promise<[PanelItem[], PanelItem[]]>;
}

let notes: Notes | null = null;
onMemoryIdle(() => (notes = null));
let hearing = false;
/** Read again on the next `[[` once a note under the folder came or went. */
function hear(): void {
  if (hearing) return;
  hearing = true;
  onDiskChanged((changed) => {
    if (notes && entriesChangedUnder(changed, notes.root)) notes = null;
  });
}

/** Each note, linked from `from` (an unsaved document: the folder's top)
 *  as `metadata.linkTo` writes a wiki link there. */
export function noteItems(
  files: readonly IndexedFile[],
  folder: string,
  from: string,
  style: LinkStyle,
): Promise<PanelItem[]> {
  const all = files.map((f) => f.path);
  const among = linkFiles(folder, all, linksAmong(folder, all));
  // Every note's link asked at once: one call to the backend's resolver.
  return Promise.all(
    files
      .filter((f) => isNoteFile(f.rel))
      .map(async (f) => {
        const slash = f.rel.lastIndexOf("/");
        return {
          label: noteStem(f.rel.slice(slash + 1)),
          insert: await linkToTarget(among, f.path, from, style),
          icon: "file",
          ...(slash > 0 ? { detail: f.rel.slice(0, slash) } : {}),
        };
      }),
  );
}

function load(folder: string, from: string, key: string): Notes {
  const lists = Promise.all([folderIndex(folder), linkStyleAt(from)]).then(
    async ([index, style]) => {
      const items = await noteItems(index.files, folder, from, style);
      return [items, items.map((i) => ({ ...i, replaceAfter: 2 }))] as [
        PanelItem[],
        PanelItem[],
      ];
    },
  );
  return { key, root: folder, lists };
}

export function registerNoteCompletion(title: () => string): () => void {
  return addCompletionSource({
    id: "textus.notes",
    owner: "core",
    where: "text",
    fallback: true,
    pattern: /\[\[([^[\]|#^\n]*)$/,
    title,
    provide: ({ after, path }) => {
      // The window's folder, where `[[` looks.
      const root = windowFolder();
      if (!root) return null;
      const from = path ?? `${root.replace(/[\\/]+$/, "")}/Untitled.md`;
      const key = `${root}\n${from}`;
      hear();
      if (!notes || notes.key !== key) notes = load(root, from, key);
      const paired = after.startsWith("]]");
      return notes.lists.then(
        (lists) => ({ items: lists[paired ? 1 : 0], complete: true }),
        () => null,
      );
    },
  });
}
