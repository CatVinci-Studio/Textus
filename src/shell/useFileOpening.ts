import { readDocument as readDiskDocument } from "../editor/document/tab-disk";
import { fill } from "../platform/i18n/fill";
import { wasClosed } from "./close-flow";
import { useCallback, useRef } from "react";
import {
  makeBlankTab,
  tabIsUntouchedDraft,
  windowIsUntouched,
  type DocTab,
} from "../editor/document/doc-tabs";
import { exportDoc, fs, session, windowIpc } from "../platform/ipc";
import { useDocumentOpener } from "./useDocumentOpener";
import { isFolder } from "./window-file-events";
import { setTabJump, type TabJump } from "../editor/tab-jump";
import { lastCaret, lastScroll } from "../editor/document/last-places";
import { lastViewMode } from "../editor/modes/view-mode";
import {
  isWordDocument,
  wordDocumentTab,
} from "../editor/document/word-import";
import { showMessage } from "../ui/controls/app-dialog";
import { showNotice } from "../ui/controls/notices";
import { loadPlugins, revealInPluginTab } from "../panels/plugins/manager";
import type { DocumentPlace } from "../panels/plugins/app-bridge";
import type { Where } from "../panels/plugins/app-bridge";
import {
  customEditorFor,
  customEditorForContent,
} from "../panels/plugins/store/plugin-lookup";
import { basename } from "../platform/utils/path";
import { isDocumentName, textFileOf } from "../editor/document/document-name";
import { documentPathOf } from "../editor/document/folder-documents";
import { placeOnArrival } from "../ui/layout/store";
import { besideOrSay, openBesideOrSay } from "./menu/split-here";
import type { Strings } from "../platform/i18n/strings";
import type { TabState } from "./tabs/useTabState";
import { splitForDrop } from "./islands/split-drop";
import type { DropTarget } from "../ui/layout/drop-zones";
import { explainError } from "../platform/utils/error-explain";
import { isBinaryContent, openUnreadable } from "./open-unreadable";
import { pluginTab } from "./plugin-tab";
import { opensReadOnly } from "../editor/document/read-only";
import { loadSettings } from "../platform/prefs/settings-store";
import { tabInUse } from "../ui/layout/store";

/** How a document opens, beyond which file. */
export interface OpenOptions {
  /** A followed link's `#heading`, scrolled to once the tab shows. */
  anchor?: string;
  /** Reopening it (last session, Open Recent): at its last caret. */
  restoreCaret?: boolean;
  /** The window's saved session coming back: opened as it was last time,
   *  no plugin offered. */
  reopening?: boolean;
  /** As a document of ours even where a plugin opens that file type. */
  asDocument?: boolean;
  /** A plugin opened it at a place: gone to once the tab shows. */
  place?: DocumentPlace;
  /** The words a folder search found at `place`, marked when it shows. */
  found?: string;
  /** In a tab of its own (the default), beside the tab in front, or in
   *  its place. */
  where?: Where;
  /** A plugin asked for `where`: a window with no room for it just opens
   *  a tab, saying nothing. */
  byPlugin?: boolean;
  /** Dropped over the documents: opens on that side. */
  drop?: DropTarget;
  /** A single click to look: in the preview tab (DocTab.preview). */
  preview?: boolean;
}

/** Where a document just read from disk should open, if not at its top. */
function openingJump(
  open: OpenOptions,
  path: string,
  version: string | null,
  restoreCarets: boolean,
): TabJump | null {
  if (open.place)
    return { kind: "place", place: open.place, found: open.found };
  if (open.anchor) return { kind: "heading", anchor: open.anchor };
  const at =
    open.restoreCaret && restoreCarets ? lastCaret(path, version) : null;
  // Where it was read, if kept, decides the page; the caret only goes back.
  return at && { kind: "caret", at, stay: !!lastScroll(path, version) };
}

/** Tabs made for a path, until they are among the window's tabs: an open
 *  of the same path meanwhile shows that one instead of making another. */
function useJustOpened(tabsRef: TabState["tabsRef"]) {
  const opened = useRef(new Map<string, { id: string; at: number }>());
  const justOpened = useCallback(
    (path: string): string | null => {
      const made = opened.current.get(path);
      if (!made) return null;
      if (
        wasClosed(made.id) ||
        tabsRef.current.some((tab) => tab.id === made.id)
      ) {
        opened.current.delete(path);
        return null;
      }
      // Still arriving (a moment); a time limit too, should it never come.
      if (Date.now() - made.at < 2000) return made.id;
      opened.current.delete(path);
      return null;
    },
    [tabsRef],
  );
  return { opened, justOpened };
}

/** File > Open, and File > Open Recent. */
function useOpenMenus(
  openFile: (path: string, open?: OpenOptions) => Promise<void>,
  dialogFilters: { textFilter: string; wordFilter: string; allFilter: string },
  liveTabs: TabState["liveTabs"],
) {
  const openFileDialog = useCallback(async () => {
    const picked = await fs.openFileDialog(dialogFilters);
    if (picked) await openFile(picked);
  }, [openFile, dialogFilters]);

  // File > Open Recent: an untouched window takes the file as File > Open
  // would; otherwise it opens as a file from outside does.
  const openRecentFile = useCallback(
    async (path: string) => {
      if (windowIsUntouched(liveTabs()))
        await openFile(path, { restoreCaret: true });
      else await windowIpc.openPaths([path]);
    },
    [liveTabs, openFile],
  );

  return { openFileDialog, openRecentFile };
}

/**
 * Every way a file on disk becomes an open document in this window: a new
 * tab, or the tab it is in already.
 */
export function useFileOpening(opts: {
  tabState: TabState;
  /** File > Open's file-type names besides Markdown, in the UI language. */
  dialogFilters: { textFilter: string; wordFilter: string; allFilter: string };
  /** Whether reopening a document goes to its last caret. */
  restoreCarets: boolean;
  t: Strings;
}) {
  const { tabState, dialogFilters, restoreCarets, t } = opts;
  const { tabsRef, liveTabs, setTabs, activeTabId, setActiveTabId, updateTab } =
    tabState;

  // What a tab holds once `path` is opened. A Word document becomes a new,
  // unsaved document; null when that failed (already reported).
  const readDocument = useCallback(
    async (
      path: string,
      asDocument = false,
      place?: DocumentPlace,
      /** Reopened as last time: no plugin offered, nothing waited on. */
      reopening = false,
    ): Promise<Partial<DocTab> | null> => {
      // A file type a plugin opens is its tab, not a document. Plugins load
      // first: a file opened at launch may come before them.
      if (!asDocument) await loadPlugins().catch(() => {});
      const editor = asDocument ? null : customEditorFor(path);
      if (editor) return pluginTab(path, editor, place);
      if (isWordDocument(path)) {
        try {
          const doc = await wordDocumentTab(path);
          // Said like any other note: it may look different as Markdown.
          showNotice(fill(t.wordImportNotice, { name: basename(path) }));
          return { ...doc, view: undefined };
        } catch (err) {
          void showMessage(
            `${fill(t.wordImportFailed, { name: basename(path) })}\n${explainError(err, t)}`,
            { tone: "error" },
          );
          return null;
        }
      }
      let read: Awaited<ReturnType<typeof readDiskDocument>>;
      try {
        read = await readDiskDocument(path);
      } catch (err) {
        // Not text. A folder is the caller's to open.
        if (asDocument || (await isFolder(path))) throw err;
        return openUnreadable(path, err, { reopening, place, t });
      }
      const { content, disk } = read;
      if (!asDocument && isBinaryContent(content))
        return openUnreadable(path, new Error("not text"), {
          reopening,
          place,
          t,
        });
      // Text that isn't a document (a web page): the official plugin that
      // shows it is offered first; declined, it opens as text.
      if (
        !asDocument &&
        !reopening &&
        !isDocumentName(basename(path)) &&
        !textFileOf(path)?.claimed
      ) {
        const { offerPluginToOpen } =
          await import("../panels/plugins/store/open-offer");
        const offered = await offerPluginToOpen(path, t);
        const now = offered === "on" ? customEditorFor(path) : null;
        if (now) return pluginTab(path, now, place);
        // Another file tapped since: that one is opening instead.
        if (offered === "dropped") return null;
        if (offered === "system") {
          await exportDoc.openLinkedFile(path);
          return null;
        }
      }
      // A Markdown document a plugin claims by its front matter (a board).
      const claimed = asDocument ? null : customEditorForContent(path, content);
      if (claimed) return pluginTab(path, claimed, place);
      void session.addRecentFile(path);
      void import("../panels/plugins/store/open-offer").then((offer) =>
        offer.offerForContent(content, t),
      );
      return {
        path,
        content,
        savedContent: content,
        disk,
        importedFrom: undefined,
        view: undefined,
        // Text that isn't Markdown (YAML, a web page) shows as plain text,
        // whatever the window's view, read-only unless a plugin's textFiles
        // takes its type. A document opens in reading mode as its file was
        // left, or as Settings' openInReadingMode says.
        ...(textFileOf(path) && { sourceMode: true, splitView: false }),
        ...((!asDocument && textFileOf(path)?.claimed === false) ||
        opensReadOnly(path, content, loadSettings().openInReadingMode)
          ? { readOnly: true }
          : {}),
      };
    },
    [t],
  );

  const { opened, justOpened } = useJustOpened(tabsRef);
  const openPathInTab = useCallback(
    async (asked: string, open: OpenOptions = {}) => {
      const path = await documentPathOf(asked);
      // Beside the tab in front: once the tab is among the window's.
      const from = tabInUse();
      const show = (id: string) => {
        setActiveTabId(id);
        const { drop } = open;
        // A tab just made takes its place as it arrives, in the same
        // update: never drawn first in front where it doesn't stay.
        const arriving = !tabsRef.current.some((tab) => tab.id === id);
        if (open.where === "beside") {
          const say = !open.byPlugin;
          if (arriving)
            placeOnArrival(id, (now) => besideOrSay(now, id, from, say));
          else openBesideOrSay(id, from, say);
        } else if (drop) splitForDrop(id, drop, arriving);
      };
      const existing = tabsRef.current.find(
        (tab) =>
          tab.path === path ||
          tab.importedFrom === path ||
          (!open.asDocument && tab.view?.resource === path),
      );
      if (existing) {
        // Opened on purpose (not a look): the preview tab stays.
        if (existing.preview && !open.preview)
          setTabs((prev) =>
            prev.map((tab) =>
              tab.id === existing.id ? { ...tab, preview: false } : tab,
            ),
          );
        // A plugin's file editor is asked to show the place itself.
        if (open.place && existing.view?.kind === "editor")
          revealInPluginTab(existing.id, { path, ...open.place });
        else if (open.place && !existing.sourceMode)
          setTabJump(
            existing.id,
            { kind: "place", place: open.place, found: open.found },
            true,
          );
        // Source Mode has no headings to scroll to: the tab just comes up.
        else if (open.anchor && !existing.sourceMode)
          setTabJump(
            existing.id,
            { kind: "heading", anchor: open.anchor },
            true,
          );
        show(existing.id);
        return;
      }
      // Opened again while its first open still reads the file: one tab.
      const already = justOpened(path);
      if (already) return show(already);
      const doc = await readDocument(path, open.asDocument, open.place);
      if (!doc) return;
      // Opened meanwhile, by another open or the session coming back.
      const meanwhile =
        justOpened(path) ??
        tabsRef.current.find(
          (tab) =>
            tab.path === path ||
            tab.importedFrom === path ||
            (!open.asDocument && tab.view?.resource === path),
        )?.id;
      if (meanwhile) return show(meanwhile);
      // A plugin's tab has no source to show.
      const newTab: DocTab = {
        ...makeBlankTab(),
        ...(doc.view ? {} : lastViewMode()),
        ...doc,
        ...(open.preview ? { preview: true } : {}),
      };
      const jump =
        newTab.path &&
        openingJump(open, path, newTab.disk?.version ?? null, restoreCarets);
      if (jump) setTabJump(newTab.id, jump);
      opened.current.set(path, { id: newTab.id, at: Date.now() });
      setTabs((prev) => [...prev, newTab]);
      show(newTab.id);
    },
    [
      tabsRef,
      setTabs,
      setActiveTabId,
      restoreCarets,
      readDocument,
      justOpened,
      opened,
    ],
  );

  // A session's documents coming back: read side by side and made into
  // tabs at their last caret, for the caller to add in one update.
  const tabsForPaths = useCallback(
    async (paths: string[], reopening = false): Promise<DocTab[]> => {
      const docs = await Promise.all(
        paths.map((path) =>
          readDocument(path, false, undefined, reopening).catch(() => null),
        ),
      );
      return docs.flatMap((doc, i) => {
        if (!doc) return [];
        const tab: DocTab = {
          ...makeBlankTab(),
          ...(doc.view ? {} : lastViewMode()),
          ...doc,
        };
        const jump =
          tab.path &&
          openingJump(
            { restoreCaret: true },
            paths[i],
            tab.disk?.version ?? null,
            restoreCarets,
          );
        if (jump) setTabJump(tab.id, jump);
        return [tab];
      });
    },
    [restoreCarets, readDocument],
  );

  // Window mode's replace step, shared by the clean path and the save
  // prompt's resolution.
  const replaceTabWithFile = useCallback(
    async (tabId: string, path: string, open: OpenOptions = {}) => {
      const doc = await readDocument(
        path,
        open.asDocument,
        undefined,
        open.reopening,
      );
      if (!doc) return;
      // Taken by the editor the new reloadKey mounts.
      const jump =
        doc.path &&
        openingJump(open, path, doc.disk?.version ?? null, restoreCarets);
      if (jump) setTabJump(tabId, jump);
      const reloadKey =
        (tabsRef.current.find((tb) => tb.id === tabId)?.reloadKey ?? 0) + 1;
      // A start page the file opens into is a document from now on.
      updateTab(tabId, {
        ...doc,
        reloadKey,
        preview: !!open.preview,
        start: false,
      });
    },
    [tabsRef, updateTab, restoreCarets, readDocument],
  );

  // One rule in the window: a file open already comes to the front, an
  // untouched draft in front gives way to it, a look (preview) takes the
  // preview tab while nothing is written in it, anything else gets a tab of
  // its own; nothing written is replaced. (The setting only says where files
  // from outside go: startup-restore and the native side.)
  const openFile = useCallback(
    async (asked: string, open: OpenOptions = {}) => {
      const path = await documentPathOf(asked);
      // Live: an edit still being debounced is no longer untouched.
      const tabs = liveTabs();
      const front = tabs.find((tab) => tab.id === activeTabId);
      const alreadyOpen = tabs.some(
        (tab) => tab.path === path || tab.importedFrom === path,
      );
      const spare =
        open.preview &&
        !alreadyOpen &&
        tabs.find(
          (tab) => tab.preview && tab.content === tab.savedContent && !tab.view,
        );
      if (spare) {
        await replaceTabWithFile(spare.id, path, open);
        setActiveTabId(spare.id);
        return;
      }
      // Dropped on a document: that one is what may give way, not the
      // one in front of another island.
      const { drop } = open;
      const into = drop
        ? drop.zone === "center"
          ? tabs.find((tab) => tab.id === drop.tabId)
          : undefined
        : front;
      if (into && tabIsUntouchedDraft(into) && !alreadyOpen && !open.where) {
        await replaceTabWithFile(into.id, path, open);
        if (into.id !== activeTabId) setActiveTabId(into.id);
      } else await openPathInTab(path, open);
    },
    [activeTabId, openPathInTab, replaceTabWithFile, liveTabs, setActiveTabId],
  );

  // Links, cards, projects and the detached chat: each in a tab of its own.
  useDocumentOpener(openPathInTab, t);

  const { openFileDialog, openRecentFile } = useOpenMenus(
    openFile,
    dialogFilters,
    liveTabs,
  );

  return {
    openPathInTab,
    tabsForPaths,
    replaceTabWithFile,
    openFile,
    openFileDialog,
    openRecentFile,
  };
}
