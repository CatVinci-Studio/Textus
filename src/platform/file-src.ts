import { convertFileSrc } from "@tauri-apps/api/core";

/** A URL the page can load a file on disk from. */
export function fileSrc(path: string): string {
  return convertFileSrc(path);
}

/** Where a plugin's own files are served (plugins/scheme.rs), ending in "/";
 *  null where nothing serves them (the dev browser's shim). */
export function pluginFilesBase(): string | null {
  return convertFileSrc("", "textus-plugin") || null;
}
