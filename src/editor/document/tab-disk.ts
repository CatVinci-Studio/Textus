import type { TabDisk } from "../../platform/bindings/window";
import type { DiskState, Version } from "../../platform/bindings/files";
import { fs } from "../../platform/ipc";
import { detectFormat, toEditorText, toFileText } from "./file-format";
import { openedText } from "./tracked-file";

/*
 * What a tab knows of its file: the version it last read or wrote there
 * (opaque; only compared), and how the file ends its lines and whether it
 * opens with a BOM, so a save writes it back the same way without reading
 * it first. Null for a draft. Generated from `TabDisk` in
 * src-tauri/src/tab_drag.rs.
 */
export type { TabDisk };

/** How a file the tab didn't read is written: "\n", no BOM. */
const NEW_FILE = { crlf: false, bom: false };

/** A document's text as the editor holds it ("\n" line breaks, no BOM)
 *  and what its tab keeps of the file. */
export async function readDocument(
  path: string,
): Promise<{ content: string; disk: TabDisk }> {
  const { text, version } = await fs.readDocument(path);
  return {
    content: await openedText(path, toEditorText(text)),
    disk: { version, ...detectFormat(text) },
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
 * Writes `content` at `path` in `format`'s line endings and BOM (a file
 * the tab never read: "\n" and none), only over `expect`, the version the
 * tab holds; null writes whatever is there (a new file, Overwrite).
 * Rust side: `write_document` (src-tauri/src/disk/mod.rs).
 */
export async function writeDocument(
  path: string,
  content: string,
  format: TabDisk | null,
  expect: Version | null,
): Promise<WriteResult> {
  const { crlf, bom } = format ?? NEW_FILE;
  const written = await fs.writeDocument(
    path,
    toFileText(content, { crlf, bom }),
    expect,
  );
  return written.kind === "saved"
    ? {
        kind: "saved",
        path: written.path,
        disk: { version: written.version, crlf, bom },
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
