import { keepInList, uiList } from "../../platform/storage/ui-state";
import type { DocTab } from "./doc-tabs";

/** The documents left read-only, by path. */
function readOnlyPaths(): string[] {
  return uiList("readOnlyPaths");
}

/** Whether the tab is read-only: as set on it, else as its file was left. */
export function tabReadOnly(tab: DocTab): boolean {
  // The licenses are a record, not a guide to try things in.
  if (tab.helpDoc === "licenses") return true;
  if (tab.readOnly !== undefined) return tab.readOnly;
  return tab.path !== null && readOnlyPaths().includes(tab.path);
}

/** Remembers whether the file at `path` is read-only, for when it opens
 *  again. Turned off is kept too, so Settings' openInReadingMode doesn't
 *  turn it back on. */
export function keepReadOnly(path: string, on: boolean): void {
  keepInList("readOnlyPaths", path, on);
  keepInList("editablePaths", path, !on);
}

/** Whether a document just read from disk opens in reading mode with
 *  Settings' openInReadingMode `byDefault`: as its file was left, else by
 *  default. A file with no text yet (a note just made) opens to be written. */
export function opensReadOnly(
  path: string,
  content: string,
  byDefault: boolean,
): boolean {
  if (readOnlyPaths().includes(path)) return true;
  if (!byDefault || content === "") return false;
  return !uiList("editablePaths").includes(path);
}
