import type {
  DirEntryInfo,
  DiskState,
  DocumentRead,
  Version,
  Written,
} from "./bindings/files";
import { nativeFiles, isScopedUrl } from "./native-files";
import { isIOSApp } from "./capabilities";
import { basename, contentRelative } from "./utils/path";
import { base64Bytes, decodeText } from "./text-encoding";
import { ownError } from "./utils/error-text";

/**
 * Folders the backend can't walk, read and written here instead: a phone's
 * Files-app picks (the native plugin) and a plugin's own kind of path
 * (`files.registerProvider`, `ssh://host/…`). One shape for both, so every
 * place that reads a folder asks this, not which kind it is.
 */

export interface FarFiles {
  listFolder(url: string): Promise<DirEntryInfo[]>;
  readText(url: string): Promise<string>;
  readBase64(url: string): Promise<string>;
  writeText(url: string, text: string): Promise<void>;
  /** When the file last changed (ms), null when gone or not told; a
   *  provider without it gets no outside-change check. */
  modifiedMs?(url: string): Promise<number | null>;
  /** The new entry's URL; a taken name is refused. */
  createEntry(folder: string, name: string, isFolder: boolean): Promise<string>;
  renameEntry(url: string, name: string): Promise<string>;
  moveEntry(url: string, from: string, into: string): Promise<string>;
  deleteEntry(url: string): Promise<unknown>;
}

/** Each plugin provider's files, by its scheme. */
const providers = new Map<string, FarFiles>();

const schemeOf = (path: string) =>
  /^([a-z][a-z0-9+.-]*):\/\//i.exec(path)?.[1]?.toLowerCase();

const providerOf = (path: string): FarFiles | undefined => {
  const scheme = schemeOf(path);
  return scheme ? providers.get(scheme) : undefined;
};

/** A plugin's paths under `scheme`, or (null) no longer. */
export function setFarProvider(scheme: string, files: FarFiles | null): void {
  if (files) providers.set(scheme.toLowerCase(), files);
  else providers.delete(scheme.toLowerCase());
}

/** Whether `path` is read here rather than by the backend. */
export const isFarUrl = (path: string): boolean =>
  isScopedUrl(path) || providerOf(path) !== undefined;

/** Schemes that are never a plugin's. */
export const RESERVED_SCHEMES: readonly string[] = [
  "file",
  "content",
  "http",
  "https",
  "data",
  "blob",
  "asset",
  "tauri",
  "textus",
  "mailto",
];

/** Whether `path` is a plugin's, its provider gone or not: never one for
 *  the backend, which would take it for a relative path. */
export const isProviderUrl = (path: string): boolean => {
  const scheme = schemeOf(path);
  return !!scheme && !RESERVED_SCHEMES.includes(scheme);
};

/** How `path` is read: its provider's, or the native plugin's. */
export const farFiles = (path: string): FarFiles =>
  providerOf(path) ?? nativeFiles;

/** When a far file last changed, by its provider; null where it isn't
 *  told. */
export const farModifiedMs = (path: string): Promise<number | null> =>
  farFiles(path).modifiedMs?.(path) ?? Promise.resolve(null);

/** A far file's state, its version being the time its provider gives. A
 *  provider that tells no times has one version for every file: its
 *  files are never taken as changed by another app. */
async function farState(path: string): Promise<DiskState> {
  const files = farFiles(path);
  if (!files.modifiedMs) return { kind: "present", version: "far" };
  const ms = await files.modifiedMs(path);
  return ms === null
    ? { kind: "gone" }
    : { kind: "present", version: `far:${ms}` };
}

/** A far file's text and encoding: a phone's pick read as bytes, so a GBK
 *  or UTF-16 file opens as the backend's would; a plugin's provider
 *  decodes its own text. */
async function farText(path: string): Promise<Omit<DocumentRead, "version">> {
  const files = farFiles(path);
  if (files !== nativeFiles)
    return { text: await files.readText(path), encoding: "utf8" };
  const read = decodeText(base64Bytes(await files.readBase64(path)));
  if (!read) throw new Error(ownError("notDocument"));
  return read;
}

/** The backend's document reads and guarded writes (src-tauri/crates/files/src/disk),
 *  for a far file. The look and the write are two calls to the provider:
 *  another device's write between them is not seen. Written as the
 *  provider writes text, UTF-8, which the saved tab then says. */
export const farDocuments = {
  state: farState,
  read: async (path: string): Promise<DocumentRead> => {
    const [read, state] = await Promise.all([farText(path), farState(path)]);
    return {
      ...read,
      version: state.kind === "present" ? state.version : "",
    };
  },
  write: async (
    path: string,
    text: string,
    expected: Version | null,
  ): Promise<Written> => {
    if (expected !== null) {
      const now = await farState(path);
      if (now.kind === "gone") return { kind: "gone" };
      if (now.kind === "present" && now.version !== expected)
        return { kind: "changed", version: now.version };
    }
    await farFiles(path).writeText(path, text);
    const after = await farState(path);
    return {
      kind: "saved",
      path,
      version: after.kind === "present" ? after.version : "",
      encoding: "utf8",
    };
  },
};

/** Where a folder's entries are made, renamed, moved and deleted here: an
 *  Android pick or a provider's path; null for the backend's (an iOS pick
 *  is a plain path once opened). */
export function farEntries(path: string): FarFiles | null {
  const provider = providerOf(path);
  if (provider) return provider;
  return isScopedUrl(path) && !isIOSApp ? nativeFiles : null;
}

/** `url` as a path below the far folder `root` ("inbox/a.md"); its name
 *  when it isn't below it. */
export function farRelative(root: string, url: string): string {
  if (root.startsWith("content://"))
    return contentRelative(root, url) ?? basename(url);
  const base = root.replace(/\/+$/, "");
  return url.startsWith(`${base}/`)
    ? url.slice(base.length + 1)
    : basename(url);
}

/** A document saved in a far folder: plugins' view of it read again. */
export function contentWritten(): void {
  if (!isIOSApp)
    void import("./far-plugin-fs").then((m) => m.contentFolderChanged());
}
