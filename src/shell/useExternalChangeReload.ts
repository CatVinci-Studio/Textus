import { subscribeSplit, windowLayout } from "../ui/layout/store";
import { panesOf } from "../ui/layout/tree";
import { useEffect } from "react";
import { thisWindow } from "../platform/this-window";
import { tabIsDirty, type DocTab } from "../editor/document/doc-tabs";
import {
  diskState,
  readDocument,
  type TabDisk,
} from "../editor/document/tab-disk";
import { unlistenAll } from "../platform/events";
import { FILE_RELOADED_EVENT, sendAppEvent } from "../platform/utils/events";
import { fileTextFor } from "../editor/document/tracked-file";
import { openDocumentAt } from "../ui/registry/open-documents";
import { emitPluginEvent } from "../panels/plugins/app-bridge";
import { follow, onDiskChanged } from "../platform/disk-changes";
import { isFarUrl } from "../platform/far-files";
import type { DiskState } from "../platform/bindings/files";

// A clean tab whose file another app (or the app: a plugin, an agent, a
// link rewritten, another window) changed takes the new text (in place
// when open in an editor); a dirty tab waits for the save-time question.
// The backend says which file changed and its new version
// (platform/disk-changes.ts); a version the tab already holds - its own
// save - is no news. It is told which tabs are in front, and looks at a
// tab coming forward itself; a far file (a phone's pick, a plugin's
// path), which the backend never sees, is looked at here then and as the
// window comes to the front.

/** The tabs whose documents are on screen: each island's in front. */
function shownTabIds(): Set<string> {
  return new Set(
    panesOf(windowLayout().root).flatMap((pane) =>
      pane.front ? [pane.front] : [],
    ),
  );
}

/**
 * Tab `tab` takes `content`, its file's text on disk as `disk`, as saved:
 * in place when open in an editor - one undo step, so the AI conversation
 * the editor holds goes on (an agent writing the file itself, mid-turn) -
 * otherwise by a remount.
 */
export function takeDiskText(
  tab: DocTab,
  content: string,
  disk: TabDisk,
  liveTabs: () => DocTab[],
  updateTab: (id: string, patch: Partial<DocTab>) => void,
): void {
  if (!tab.path) return;
  // Before the tab takes it: a plugin keeping versions records both.
  emitPluginEvent("fileChangeOnDisk", {
    path: tab.path,
    before: tab.savedContent,
    after: content,
  });
  const open = openDocumentAt(tab.path);
  if (open?.replaceText(content, open.revision())) {
    // As the editor writes it out: what it reports from now on.
    const shown = liveTabs().find((tb) => tb.id === tab.id)?.content ?? content;
    updateTab(tab.id, {
      content: shown,
      savedContent: shown,
      disk,
    });
  } else
    updateTab(tab.id, {
      content,
      savedContent: content,
      disk,
      reloadKey: tab.reloadKey + 1,
    });
  sendAppEvent(FILE_RELOADED_EVENT, tab.path);
}

export function useExternalChangeReload(
  liveTabs: () => DocTab[],
  tabsRef: { readonly current: DocTab[] },
  updateTab: (id: string, patch: Partial<DocTab>) => void,
): void {
  useEffect(() => {
    /** Tab `id`'s file is at `state` now: taken when it is clean and the
     *  text differs, else only its version. */
    const changed = async (id: string, state: DiskState) => {
      const tab = tabsRef.current.find((tb) => tb.id === id);
      // Deleted or unreadable: kept as it is; Save asks before recreating.
      if (!tab?.path || state.kind !== "present") return;
      if (state.version === tab.disk?.version) return;
      const now = liveTabs().find((tb) => tb.id === id);
      // Dirty: the save-time question decides.
      if (!now || tabIsDirty(now)) return;
      const read = await readDocument(tab.path).catch(() => null);
      if (read === null) return;
      // Re-check the live tab: the user may have typed during the read.
      const live = liveTabs().find((tb) => tb.id === id);
      if (!live || tabIsDirty(live)) return;
      const { content, disk } = read;
      // Touched but unchanged (iCloud re-stamps files): a remount would
      // only throw away the open AI conversation.
      if (
        content === live.savedContent ||
        content === fileTextFor(tab.path, live.savedContent)
      )
        return updateTab(id, { disk });
      takeDiskText(live, content, disk, liveTabs, updateTab);
    };
    // The backend tells a file as the window follows it.
    const tabsAt = (path: string) =>
      tabsRef.current.filter((tab) => tab.path === path);

    // Every write, this window's too (a link rewritten after a move, an
    // agent's write to a tab in the back): a tab's own save is the version
    // it holds, or a dirty tab until the save lands.
    const stopChanges = onDiskChanged((event) => {
      for (const { path, state } of event.files)
        for (const tab of tabsAt(path)) void changed(tab.id, state);
    });

    // What the tabs' files are, and which are in front, followed by the
    // backend.
    const following = follow();
    const followTabs = (shown: Set<string>) =>
      following.set({
        dirs: [],
        files: tabsRef.current.flatMap((tab) => (tab.path ? [tab.path] : [])),
        shown: tabsRef.current.flatMap((tab) =>
          tab.path && shown.has(tab.id) ? [tab.path] : [],
        ),
      });

    // A far file, which the backend never sees, looked at here.
    const lookAt = (ids: Set<string> | null) => {
      for (const tab of tabsRef.current)
        if (tab.path && isFarUrl(tab.path) && (!ids || ids.has(tab.id))) {
          const id = tab.id;
          void diskState(tab.path).then(
            (state) => changed(id, state),
            () => {},
          );
        }
    };
    const unlisten = thisWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) lookAt(null);
    });
    const stopFocus = unlistenAll(unlisten);
    // The files followed follow the tabs, and which are in front; a far
    // one coming to the front is looked at at once.
    const followed = (shown: Set<string>) =>
      tabsRef.current
        .map((tab) => `${shown.has(tab.id) ? "+" : "-"}${tab.path}`)
        .join("\n");
    let fronts = shownTabIds();
    let was = followed(fronts);
    followTabs(fronts);
    const stopFronts = subscribeSplit(() => {
      const now = shownTabIds();
      const came = [...now].filter((id) => !fronts.has(id));
      fronts = now;
      const next = followed(now);
      if (next !== was) {
        was = next;
        followTabs(now);
      }
      if (came.length) lookAt(new Set(came));
    });
    return () => {
      stopChanges();
      following.stop();
      stopFocus();
      stopFronts();
    };
  }, [updateTab, liveTabs, tabsRef]);
}
