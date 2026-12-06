import { restoreZooms } from "../engine/zoom/tab-zoom";
import type { DocTab } from "./doc-tabs";
import {
  activateTab,
  setSplitLayout,
  tabInUse,
  windowTabs,
} from "../engine/layout/store";
import { asRoot } from "../engine/layout/ops";
import { mapPanes, panesOf, type LayoutNode } from "../engine/layout/tree";
import { buildSaved, readSavedSplit, savedPaths } from "../engine/layout/saved";
import type { WindowSession } from "./launch-window";

/**
 * A window's islands brought back, as the last step of the launch's
 * restore (startup-restore.ts) and in the same run: its documents are in
 * the window's tabs by then, read from the one session record the launch
 * took (launch-window.ts), so the islands are built from those tabs at
 * once - never a frame or a timer later, and never from a second reading
 * of what the window has.
 */

/** A file's tab by its path: a document's, or a plugin's tab of a file. */
export const pathOf = (tab: DocTab) => tab.path ?? tab.view?.resource ?? null;

/** The saved islands with the draft the launch put in front (a split
 *  keeps only files) in front of the first island, or as they were. */
export function withDraftInFront(
  root: LayoutNode,
  tabs: readonly DocTab[],
  inUse: string,
): LayoutNode {
  const draft = tabs.find((tab) => tab.id === inUse && !pathOf(tab));
  const [first] = panesOf(root);
  if (!draft || !first) return root;
  return mapPanes(root, (p) =>
    p.id === first.id
      ? { ...p, tabs: [...p.tabs, draft.id], front: draft.id }
      : p,
  );
}

/** `root` with tab `id` in front: of the island holding it, else of the
 *  first; and that island. */
export function withTabInFront(
  root: LayoutNode,
  id: string,
): { root: LayoutNode; island: string } {
  const panes = panesOf(root);
  const holder = panes.find((p) => p.tabs.includes(id)) ?? panes[0];
  return {
    root: mapPanes(root, (p) =>
      p.id === holder.id
        ? {
            ...p,
            tabs: p.tabs.includes(id) ? p.tabs : [...p.tabs, id],
            front: id,
          }
        : p,
    ),
    island: holder.id,
  };
}

/**
 * Puts the window's islands and its documents' zooms back from `taken`,
 * over the tabs the restore opened. `zoomTogether`: every document is
 * zoomed together, none keeps a zoom of its own.
 */
export function restoreWindowLayout(
  taken: WindowSession | null,
  zoomTogether: boolean,
): void {
  const raw = taken?.layout ?? null;
  const tabs = windowTabs<DocTab>();
  // Each document's own zoom, by its file: the zoom kept in settings is
  // only the one new tabs start at.
  if (!zoomTogether && raw && typeof raw === "object")
    restoreZooms(
      (raw as { zooms?: unknown }).zooms,
      new Map(
        tabs.flatMap((tab) => {
          const path = pathOf(tab);
          return path ? [[path, tab.id] as const] : [];
        }),
      ),
    );
  const saved = readSavedSplit(raw);
  // One island: the restore already opened its front document in the tab
  // in use; nothing here pulls focus from what the user picked.
  if (!saved) return;
  const idOf = new Map<string, string>();
  for (const tab of tabs) {
    const path = pathOf(tab);
    if (
      path &&
      (savedPaths(saved).includes(path) || taken?.opened?.includes(path))
    )
      idOf.set(path, tab.id);
  }
  const built = buildSaved(saved, idOf);
  const root = built && withDraftInFront(built, tabs, tabInUse());
  if (!root || root.kind !== "split") return;
  // A document opened from outside in front, in its island; else the
  // first island's, so the split keeps them all.
  const opened = taken?.opened?.[0];
  const openedId = opened ? idOf.get(opened) : undefined;
  const shown = openedId
    ? withTabInFront(root, openedId)
    : { root, island: panesOf(root)[0].id };
  const front = panesOf(shown.root).find((p) => p.id === shown.island)?.front;
  if (front) activateTab(front);
  setSplitLayout({ root: asRoot(shown.root), focus: shown.island });
}
