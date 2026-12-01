import { useEffect, useState, useSyncExternalStore } from "react";
import { onZoom, zoomsByPath, zoomVersion } from "../../engine/zoom/tab-zoom";
import type { DocTab } from "../../document/doc-tabs";
import { session } from "../../platform/ipc";
import { canUseWindows } from "../../platform/capabilities";
import { trackWrite } from "../../storage/pending-writes";
import {
  startupRestored,
  subscribeStartupRestored,
} from "../../document/reload-tabs";
import {
  subscribeSplit,
  windowLayout,
  windowTabs,
} from "../../engine/layout/store";
import { saveNode } from "../../engine/layout/saved";
import { pathOf } from "../../document/window-restore";

/** How long the zoom rests before the session keeps it: a pinch without
 *  a preview zooms on every frame. */
const ZOOM_REST_MS = 400;

/** Changes once the documents' zoom has come to rest after a change. */
function useZoomAtRest(): number {
  const [version, setVersion] = useState(zoomVersion);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onZoom(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setVersion(zoomVersion()), ZOOM_REST_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);
  return version;
}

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
  const zoomed = useZoomAtRest();

  const paths = tabs.flatMap((tab) => pathOf(tab) ?? []);
  const key = JSON.stringify([paths, layout.root, folder, zoomed]);
  useEffect(() => {
    if (!canUseWindows || !ready) return;
    const byId = new Map(
      windowTabs<DocTab>().map((tab) => [tab.id, pathOf(tab)]),
    );
    const tree = saveNode(layout.root, (id) => byId.get(id) ?? null);
    const zooms = zoomsByPath((id) => byId.get(id) ?? null);
    void trackWrite(
      session.updateWindow({
        paths: [...new Set(paths)],
        layout: tree ? { tree, zooms } : null,
        folder,
      }),
    ).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by its key
  }, [key, ready]);
}
