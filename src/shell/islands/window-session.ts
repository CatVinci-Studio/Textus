import { useEffect, useSyncExternalStore } from "react";
import {
  landedVersion,
  onZoomLanded,
  zoomsByPath,
} from "../../ui/zoom/tab-zoom";
import type { DocTab } from "../../editor/document/doc-tabs";
import { session } from "../../platform/ipc";
import { canUseWindows } from "../../platform/capabilities";
import { trackWrite } from "../../platform/storage/pending-writes";
import {
  startupRestored,
  subscribeStartupRestored,
} from "../../editor/document/reload-tabs";
import {
  subscribeSplit,
  windowLayout,
  windowTabs,
} from "../../ui/layout/store";
import { saveNode } from "../../ui/layout/saved";
import { pathOf } from "../../editor/document/window-restore";
import { useKeyed } from "../../platform/utils/hooks/useKeyed";

/**
 * Keeps this window's session written as it changes: its documents, its
 * islands, its folder, its zooms. The launch brings them back
 * (document/window-restore.ts).
 */
export function useWindowSession(
  tabs: readonly DocTab[],
  folder: string | null,
): void {
  // Written only once the launch has put the window back (its documents
  // and islands, one run): a start with only some documents open can't
  // overwrite the islands saved.
  const ready = useSyncExternalStore(subscribeStartupRestored, startupRestored);
  const layout = useSyncExternalStore(subscribeSplit, windowLayout);
  const zoomed = useSyncExternalStore(onZoomLanded, landedVersion);

  // Written when what is saved changes, not as the same is made again.
  const shownPaths = tabs.flatMap((tab) => pathOf(tab) ?? []);
  const paths = useKeyed(shownPaths, JSON.stringify(shownPaths));
  const root = useKeyed(layout.root, JSON.stringify(layout.root));
  useEffect(() => {
    if (!canUseWindows || !ready) return;
    const byId = new Map(
      windowTabs<DocTab>().map((tab) => [tab.id, pathOf(tab)]),
    );
    const tree = saveNode(root, (id) => byId.get(id) ?? null);
    const zooms = zoomsByPath((id) => byId.get(id) ?? null);
    void trackWrite(
      session.updateWindow({
        paths: [...new Set(paths)],
        layout: tree ? { tree, zooms } : null,
        folder,
      }),
    ).catch(() => undefined);
    // zoomed: the zooms, which the store holds.
  }, [paths, root, folder, zoomed, ready]);
}
