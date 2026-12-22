import type * as Generated from "./bindings/files";
import { volumeOf } from "./volume";

/**
 * A document read with its version and written only over the version its
 * tab holds: the backend's `src-tauri/crates/files/src/disk/`, or a far folder's
 * provider.
 */
export const documentCommands = {
  /** A document's text and the version it was read at. Rust side:
   *  `read_document` (src-tauri/src/disk.rs). */
  readDocument: (path: string): Promise<Generated.DocumentRead> =>
    volumeOf(path).readDocument(path),
  /** `text` at `path` in `encoding` only over `expected` (null: whatever
   *  is there). Rust side: `write_document`. */
  writeDocument: (
    path: string,
    text: string,
    expected: Generated.Version | null,
    encoding: Generated.TextEncoding,
  ): Promise<Generated.Written> =>
    volumeOf(path).writeDocument(path, text, expected, encoding),
  /** Where `path` stands: its version, gone or unavailable. */
  diskState: (path: string): Promise<Generated.DiskState> =>
    volumeOf(path).diskState(path),
};
