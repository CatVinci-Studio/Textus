import type { TabDisk } from "../../platform/bindings/window";
import type { DiskState, Version } from "../../platform/bindings/files";
import { fs } from "../../platform/ipc";
import { detectFormat, toEditorText, toFileText } from "./file-format";
import { openedText } from "./tracked-file";

/*
 * What a tab knows of its file: the version it last read or wrote there
 * (opaque; only compared), how the file ends its lines, whether it opens
 * with a BOM and its bytes' encoding, so a save writes it back the same
 * way without reading it first. Null for a draft. Generated from
 * `TabDisk` in src-tauri/src/tab_drag.rs.
 */
export type { TabDisk };

/** How a file the tab didn't read is written: "\n", no BOM, UTF-8. */
const NEW_FILE = { crlf: false, bom: false, encoding: "utf8" } as const;

/** A document's text as the editor holds it ("\n" line breaks, no BOM)
 *  and what its tab keeps of the file. */
export async function readDocument(
  path: string,
): Promise<{ content: string; disk: TabDisk }> {
  const { text, version, encoding } = await fs.readDocument(path);
  return {
    content: await openedText(path, toEditorText(text)),
    disk: { version, ...detectFormat(text), encoding },
  };
}

/** What a guarded write came to: saved (at `path`, where the app moved
 *  the file meanwhile if it did), or not written because the file changed
 *  or went since the tab's version. */
export type WriteResult =
  | { kind: "saved"; path: string; disk: TabDisk }
  | { kind: "changed"; version: Version }
  | { kind: "gone" };

/**
 * Writes `content` at `path` in `format`'s line endings, BOM and encoding
 * (a file the tab never read: "\n", none, UTF-8), only over `expect`, the
 * version the tab holds; null writes whatever is there (a new file,
 * Overwrite).
 * Rust side: `write_document` (src-tauri/src/disk.rs).
 */
export async function writeDocument(
  path: string,
  content: string,
  format: TabDisk | null,
  expect: Version | null,
): Promise<WriteResult> {
  const { crlf, bom } = format ?? NEW_FILE;
  // A tab kept before the encoding was carried read its file as UTF-8.
  const encoding = format?.encoding ?? NEW_FILE.encoding;
  const written = await fs.writeDocument(
    path,
    toFileText(content, { crlf, bom }),
    expect,
    encoding,
  );
  return written.kind === "saved"
    ? {
        kind: "saved",
        path: written.path,
        // As written: a far folder's provider writes only UTF-8.
        disk: {
          version: written.version,
          crlf,
          bom,
          encoding: written.encoding,
        },
      }
    : written;
}

/** Where `path` stands: its version, gone, or not to be looked at now. */
export const diskState = (path: string): Promise<DiskState> =>
  fs.diskState(path);

/** Whether a file is there; one that can't be looked at counts as not. */
export async function fileExists(path: string): Promise<boolean> {
  return (await diskState(path).catch(() => null))?.kind === "present";
}

/** `disk`'s format for a new file (Save As): UTF-8, its line endings
 *  kept, and its BOM if it was UTF-8's own (UTF-16's goes with it). */
export const asUtf8 = (disk: TabDisk): TabDisk => ({
  ...disk,
  encoding: "utf8",
  bom: disk.bom && (disk.encoding ?? "utf8") === "utf8",
});

/** Whether a tab's file is anything but plain UTF-8: its encoding shown,
 *  to be converted. A tab kept before the encoding was carried is UTF-8. */
export const notPlainUtf8 = (disk: TabDisk | null): disk is TabDisk =>
  !!disk && ((disk.encoding ?? "utf8") !== "utf8" || disk.bom);

/** What a tab becomes asked to convert its file to UTF-8: written so by
 *  its next save, and unsaved till then though its text is the same. */
export function convertedToUtf8(tab: {
  content: string;
  disk: TabDisk | null;
}): { disk: TabDisk; savedContent: string } | null {
  if (!notPlainUtf8(tab.disk)) return null;
  return {
    disk: { ...tab.disk, encoding: "utf8", bom: false },
    // Any text but the tab's own: dirty, so Save and autosave write it.
    savedContent: tab.content ? "" : "\n",
  };
}
