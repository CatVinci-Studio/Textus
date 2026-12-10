import { useEffect, useRef, useState } from "react";
import { tabIsDirty, type DocTab } from "./doc-tabs";
import { createTabIdleTimers } from "./tab-idle-timers";
import { drafts } from "../../platform/ipc";
import { DRAFT_REST_MS } from "../../platform/utils/timing";
import { DRAFT_MAX_WAIT_MS } from "../../platform/utils/timing";

interface Snapshot {
  content: string;
  path: string | null;
  diskVersion: string | null;
}

/**
 * Crash recovery: every dirty tab is snapshotted a few seconds after typing
 * settles, or every 30s during a long burst; the snapshot is cleared when the
 * tab is saved or leaves. `enabled` off schedules no new snapshots. Returns a
 * cancel for window teardown, where a late timer would resurrect a
 * discarded document.
 */
export function useDraftAutosave(tabs: DocTab[], enabled: boolean): () => void {
  const [timers] = useState(() =>
    createTabIdleTimers<Snapshot>({
      idleMs: DRAFT_REST_MS,
      maxWaitMs: DRAFT_MAX_WAIT_MS,
      same: (a, b) => a.content === b.content && a.path === b.path,
    }),
  );
  const knownIdsRef = useRef<Set<string>>(new Set());
  const cancel = timers.cancelAll;

  useEffect(() => cancel, [cancel]);

  useEffect(() => {
    const seenIds = new Set(tabs.map((tab) => tab.id));

    for (const id of knownIdsRef.current) {
      if (seenIds.has(id)) continue;
      timers.cancel(id);
      void drafts.clearDraftSnapshot(id);
    }
    knownIdsRef.current = seenIds;

    if (!enabled) {
      cancel();
      return;
    }

    for (const tab of tabs) {
      if (!tabIsDirty(tab)) {
        if (timers.cancel(tab.id)) void drafts.clearDraftSnapshot(tab.id);
        continue;
      }
      timers.schedule(
        tab.id,
        {
          content: tab.content,
          path: tab.path,
          diskVersion: tab.disk?.version ?? null,
        },
        ({ content, path, diskVersion }) =>
          void drafts.saveDraftSnapshot(tab.id, path, content, diskVersion),
      );
    }
  }, [tabs, enabled, cancel, timers]);

  return cancel;
}
