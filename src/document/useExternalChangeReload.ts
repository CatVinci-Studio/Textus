import { subscribeSplit, windowLayout } from "../engine/layout/store";
import { panesOf } from "../engine/layout/tree";
import { useEffect } from "react";
import { thisWindow } from "../platform/this-window";
import { readDocText, statMtime, tabIsDirty, type DocTab } from "./doc-tabs";
import { unlistenAll } from "../platform/events";
import {
  FILE_RELOADED_EVENT,
  FILE_WRITTEN_EVENT,
  sendAppEvent,
} from "../utils/events";
import { fileTextFor } from "./tracked-file";
import { openDocumentAt } from "../registry/open-documents";
import { isInside, slashed } from "../utils/path";
import { emitPluginEvent } from "../plugins/app-bridge";
import { onNetworkDrive } from "../platform/network-drive";
import { dueForCheck, WATCH_MS } from "./outside-check";

// On focus, or when something in the window wrote a file, clean tabs whose
// file changed on disk take the new text (in place when open in an editor);
// dirty tabs wait for the save-time prompt.
// While the window shows, the documents on screen are also checked every
// moment (on a network drive less often), so another app writing one shows
// up without a click back into Textus, and so is a tab coming to the front.
// `liveTabs` includes edits the editor hasn't reported yet, which costs a
// write of each long document: only read once a file has changed; `tabsRef`
// (the model as it stands) gives the paths and times to check.

/** The tabs whose documents are on screen: each island's in front. */
function shownTabIds(): Set<string> {
  return new Set(
    panesOf(windowLayout().root).flatMap((pane) =>
      pane.front ? [pane.front] : [],
    ),
  );
}

/**
 * Tab `tab` takes `content`, its file's text on disk at `mtime`, as saved:
 * in place when open in an editor - one undo step, so the AI conversation
 * the editor holds goes on (an agent writing the file itself, mid-turn) -
 * otherwise by a remount.
 */
export function takeDiskText(
  tab: DocTab,
  content: string,
  mtime: number,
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
      diskMtime: mtime,
    });
  } else
    updateTab(tab.id, {
      content,
      savedContent: content,
      diskMtime: mtime,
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
    let checking = false;
    let again = false;
    /** When each file was last checked. */
    const checked = new Map<string, number>();
    const check = (only?: Set<string>) => {
      if (checking) {
        again = true;
        return;
      }
      checking = true;
      void (async () => {
        for (const tab of tabsRef.current) {
          if (!tab.path || (only && !only.has(tab.id))) continue;
          checked.set(tab.path, Date.now());
          const mtime = await statMtime(tab.path);
          // Deleted or unreadable: keep the buffer as-is; Save asks before recreating.
          if (mtime === null) continue;
          if (tab.diskMtime === null) {
            updateTab(tab.id, { diskMtime: mtime });
            continue;
          }
          if (mtime === tab.diskMtime) continue;
          const now = liveTabs().find((tb) => tb.id === tab.id);
          // Dirty: defer to the save-time prompt.
          if (!now || tabIsDirty(now)) continue;
          const content = await readDocText(tab.path).catch(() => null);
          if (content === null) continue;
          // Re-check the live tab: the user may have typed during the read.
          const live = liveTabs().find((tb) => tb.id === tab.id);
          if (!live || tabIsDirty(live)) continue;
          // Touched but unchanged (iCloud re-stamps files): a remount would
          // only throw away the open AI conversation.
          if (
            content === live.savedContent ||
            content === fileTextFor(tab.path, live.savedContent)
          ) {
            updateTab(tab.id, { diskMtime: mtime });
            continue;
          }
          takeDiskText(live, content, mtime, liveTabs, updateTab);
        }
      })().finally(() => {
        checking = false;
        if (again) {
          again = false;
          check();
        }
      });
    };
    const unlisten = thisWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) check();
    });
    // A write names its file (or a moved folder): only tabs there are read.
    const checkAll = (event: Event) => {
      const at = (event as CustomEvent<unknown>).detail;
      if (typeof at !== "string") return check();
      // Windows tools may write "c:\\" for the "C:\\" a tab holds.
      const key = (p: string) =>
        slashed(p).replace(/^[a-z]:/, (d) => d.toUpperCase());
      const there = tabsRef.current.filter(
        (tab) =>
          tab.path &&
          (key(tab.path) === key(at) || isInside(key(tab.path), key(at))),
      );
      if (there.length) check(new Set(there.map((tab) => tab.id)));
    };
    window.addEventListener(FILE_WRITTEN_EVENT, checkAll);
    const stopFocus = unlistenAll(unlisten);
    const watch = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const shown = shownTabIds();
      const tabs = tabsRef.current.filter((tab) => shown.has(tab.id));
      check(dueForCheck(tabs, checked, Date.now(), onNetworkDrive));
    }, WATCH_MS);
    // A tab coming to the front is checked at once, wherever its file is.
    let fronts = shownTabIds();
    const stopFronts = subscribeSplit(() => {
      const now = shownTabIds();
      const came = [...now].filter((id) => !fronts.has(id));
      fronts = now;
      if (came.length) check(new Set(came));
    });
    return () => {
      window.removeEventListener(FILE_WRITTEN_EVENT, checkAll);
      stopFocus();
      stopFronts();
      clearInterval(watch);
    };
  }, [updateTab, liveTabs, tabsRef]);
}
