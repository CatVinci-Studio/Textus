import { backend as rust } from "./backend";
import { Channel } from "@tauri-apps/api/core";
import type * as Generated from "./bindings/files";
import type { DirEntryInfo } from "./bindings/files";
import { trashesNatively } from "./capabilities";
import {
  contentWritten,
  farDocuments,
  farEntries,
  farFiles,
  farModifiedMs,
  isFarUrl,
} from "./far-files";
import { nativeFiles } from "./native-files";
import { scopedFolder } from "./scoped-folder";
import { ownError } from "./utils/error-text";
import { parentDir } from "./utils/path";

/**
 * One command surface for every kind of folder: what the backend reads and
 * writes (a desktop path, an iOS pick once opened), and a far folder read
 * through its provider (an Android pick, a plugin's own kind of path). A
 * file wrapper asks `volumeOf(path)` once; no wrapper asks which kind a
 * path is. The backend's commands are listed in `BACKEND_COMMANDS`, which
 * the dev shim is checked against (scripts/rules/volume.test.ts).
 */
export interface Volume {
  listDir(path: string): Promise<DirEntryInfo[]>;
  createEntry(
    dir: string,
    name: string,
    isDir: boolean,
  ): Promise<Generated.Created>;
  moveEntry(
    path: string,
    into: string,
    name: string | null,
    keepBoth: boolean,
  ): Promise<string>;
  renameEntry(path: string, name: string): Promise<string>;
  /** Each to the Trash in turn; where the Trash keeps each, when known. */
  trash(
    paths: readonly string[],
    root: string,
    forGood: boolean,
  ): Promise<{ places: (string | null)[]; error: unknown }>;
  index(root: string): Promise<Generated.FolderIndex>;
  search(root: string, query: string): Promise<Generated.SearchResult>;
  documents(root: string): Promise<Generated.WorkspaceDocuments>;
  pictureSize(path: string): Promise<{ width: number; height: number } | null>;
  mtime(path: string): Promise<number | null>;
  readText(path: string): Promise<string>;
  readBase64(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  /** A new file, never over one: a taken name is refused with `exists`. */
  createText(path: string, text: string): Promise<void>;
  readDocument(path: string): Promise<Generated.DocumentRead>;
  writeDocument(
    path: string,
    text: string,
    expected: Generated.Version | null,
  ): Promise<Generated.Written>;
  diskState(path: string): Promise<Generated.DiskState>;
  /** Whether pictures can be saved beside its documents. */
  pictures: boolean;
  conventions(path: string): Promise<Generated.Conventions_Serialize>;
  projectSettings(root: string): Promise<Generated.Value>;
}

/** `paths` each given to `one` in turn, up to one that fails. */
async function eachInTurn(
  paths: readonly string[],
  one: (path: string) => Promise<string | null>,
): Promise<{ places: (string | null)[]; error: unknown }> {
  const places: (string | null)[] = [];
  for (const path of paths) {
    try {
      places.push(await one(path));
    } catch (error) {
      return { places, error };
    }
  }
  return { places, error: undefined };
}

/** A folder the backend can't read sets nothing: Textus's settings apply. */
const NO_CONVENTIONS: Generated.Conventions_Serialize = {
  sources: [],
  linkStyle: null,
  linkPath: null,
  linkRoot: null,
  updateLinks: null,
  attachments: null,
  softBreaks: null,
  templates: null,
  templateFormats: null,
  daily: null,
  weekly: null,
  monthly: null,
  newNotes: null,
  ignore: [],
  detected: null,
};

/** Every backend command a volume calls: the dev shim answers each. */
export const BACKEND_COMMANDS = [
  "list_dir",
  "list_dirs",
  "tree_create_document",
  "tree_create_folder",
  "tree_move_entry",
  "tree_rename_entry",
  "tree_trash_entries",
  "index_folder",
  "search_folder_text",
  "folder_documents",
  "picture_size",
  "file_mtime_ms",
  "read_text_file",
  "read_binary_file_base64",
  "write_text_file",
  "create_text_file",
  "read_document",
  "write_document",
  "disk_state",
  "folder_conventions",
  "project_settings_read",
] as const;

/** What the backend reads and writes. */
const backend: Volume = {
  listDir: (path) => rust.files.list_dir(path),
  createEntry: (dir, name, isDir) =>
    isDir
      ? rust.files.tree_create_folder(dir, name)
      : rust.files.tree_create_document(dir, name),
  moveEntry: (path, into, name, keepBoth) =>
    rust.files.tree_move_entry(path, into, name, keepBoth),
  renameEntry: (path, name) => rust.files.tree_rename_entry(path, name),
  // A phone with a Trash of its own (iOS's Recently Deleted) is told.
  trash: (paths, root, forGood) =>
    trashesNatively
      ? eachInTurn(paths, (path) => nativeFiles.trash(path).then(() => null))
      : rust.files
          .tree_trash_entries([...paths], root, forGood)
          .then(({ places, error }) => ({ places, error: error ?? undefined })),
  index: (root) => rust.files.index_folder(root),
  search: (root, query) => rust.files.search_folder_text(root, query),
  documents: (root) => rust.files.folder_documents(root),
  pictureSize: (path) => rust.files.picture_size(path),
  mtime: (path) => rust.files.file_mtime_ms(path),
  readText: (path) => rust.files.read_text_file(path),
  readBase64: (path) => rust.files.read_binary_file_base64(path),
  writeText: (path, text) => rust.files.write_text_file(path, text),
  createText: (path, text) => rust.files.create_text_file(path, text),
  readDocument: (path) => rust.files.read_document(path),
  writeDocument: (path, text, expected) =>
    rust.files.write_document(path, text, expected),
  diskState: (path) => rust.files.disk_state(path),
  pictures: true,
  conventions: (path) => rust.files.folder_conventions(path),
  projectSettings: (root) => rust.files.project_settings_read(root),
};

/** A far folder's file `path`, read and written through its provider;
 *  its entries made, moved and trashed there too, or by the backend for
 *  an iOS pick, a plain path once opened. */
function far(path: string): Volume {
  const files = farFiles(path);
  const entries = farEntries(path);
  return {
    listDir: (at) => files.listFolder(at),
    createEntry: (dir, name, isDir) =>
      entries
        ? entries
            .createEntry(dir, name, isDir)
            .then((made) => ({ path: made, made }))
        : backend.createEntry(dir, name, isDir),
    moveEntry: (at, into, name, keepBoth) => {
      const from = parentDir(at);
      return entries && from
        ? entries.moveEntry(at, from, into)
        : backend.moveEntry(at, into, name, keepBoth);
    },
    renameEntry: (at, name) =>
      entries ? entries.renameEntry(at, name) : backend.renameEntry(at, name),
    trash: (paths, root, forGood) =>
      trashesNatively
        ? backend.trash(paths, root, forGood)
        : eachInTurn(paths, (at) =>
            farFiles(at)
              .deleteEntry(at)
              .then(() => null),
          ),
    index: (root) => scopedFolder.index(root),
    search: (root, query) => scopedFolder.search(root, query),
    documents: (root) => scopedFolder.documents(root),
    pictureSize: () => Promise.resolve(null),
    mtime: (at) => farModifiedMs(at),
    readText: (at) => files.readText(at),
    readBase64: (at) => files.readBase64(at),
    writeText: (at, text) => files.writeText(at, text).finally(contentWritten),
    createText: async (at, text) => {
      // No create-only write there: a file that reads counts as taken.
      const there = await files.readText(at).then(
        () => true,
        () => false,
      );
      if (there) throw new Error(ownError("exists"));
      return files.writeText(at, text).finally(contentWritten);
    },
    readDocument: (at) => farDocuments.read(at),
    writeDocument: (at, text, expected) =>
      farDocuments.write(at, text, expected).finally(contentWritten),
    diskState: (at) => farDocuments.state(at),
    pictures: false,
    conventions: () => Promise.resolve(NO_CONVENTIONS),
    projectSettings: () => Promise.resolve({}),
  };
}

/** How `path` is reached. */
export const volumeOf = (path: string): Volume =>
  isFarUrl(path) ? far(path) : backend;

/** Several folders at once, each answer going to `each` as it comes: the
 *  backend's in one round trip, a slow one holding back only itself; a
 *  far folder's through its provider. Rust side: `list_dirs`
 *  (commands/fs/listing.rs). */
export async function listDirs(
  paths: readonly string[],
  times: boolean,
  each: (listing: Generated.DirListing_Deserialize) => void,
): Promise<void> {
  const far = paths.filter(isFarUrl);
  const near = paths.filter((path) => !isFarUrl(path));
  const channel = new Channel<Generated.DirListing_Deserialize>();
  channel.onmessage = each;
  await Promise.all([
    near.length ? rust.files.list_dirs(near, times, channel) : null,
    ...far.map((path) =>
      volumeOf(path)
        .listDir(path)
        .then(
          (entries) => each({ path, entries }),
          (error: unknown) => each({ path, error: String(error) }),
        ),
    ),
  ]);
}
