import type { TabDisk } from "./tab-disk";

/** A bundled guide shown in a tab. */
export type HelpDoc = "markdown" | "agent" | "licenses";

// The document part of a tab in flight between windows.
export interface DetachedTabDoc {
  path: string | null;
  content: string;
  savedContent: string;
  disk: TabDisk | null;
  helpDoc?: HelpDoc;
  importedFrom?: string;
}
