import { openDocumentAt } from "../ui/registry/open-documents";
import {
  hasWillSave,
  runWillSave,
} from "../panels/plugins/contributions/will-save";
import { announceFileCreated } from "../platform/utils/events";
import { fill } from "../platform/i18n/fill";
import {
  showChoice,
  showConfirm,
  showMessage,
} from "../ui/controls/app-dialog";
import { placesSaved } from "../editor/document/last-places";
import { takeDiskText } from "./useExternalChangeReload";
import { migrateDraftImages } from "../editor/images/image-migration";
import { basename } from "../platform/utils/path";
import { isDocumentName } from "../editor/document/document-name";
import { tabIsDirty, type DocTab } from "../editor/document/doc-tabs";
import {
  asUtf8,
  convertedToUtf8,
  fileExists,
  readDocument,
  writeDocument,
  type TabDisk,
  type WriteResult,
} from "../editor/document/tab-disk";
import {
  fileTextFor,
  setTrackedWriter,
  writeRevisions,
} from "../editor/document/tracked-file";
import type { SaveOutcome } from "../editor/document/autosave";
import { session } from "../platform/ipc";
import { moveConversations } from "../panels/ai/chat/chat-history";
import { emitPluginEvent } from "../panels/plugins/app-bridge";
import type { Strings } from "../platform/i18n/strings";
import type { TabState } from "./tabs/useTabState";
import { errorCode, errorText } from "../platform/utils/error-text";
import { explainError } from "../platform/utils/error-explain";

import { useCallback, useEffect, useRef } from "react";
import type { Serialized } from "./useAutosaveTab";

/** Writes a document over the version `disk` holds (null: whatever is
 *  there), or says why it couldn't and resolves null. `auto`: an autosave,
 *  which asks no question the user already said no to. */
type WriteOrReport = (
  path: string,
  content: string,
  disk: TabDisk | null,
  expect: TabDisk["version"] | null,
  from?: string | null,
  auto?: boolean,
) => Promise<WriteResult | null>;

/** Says why a write failed, and resolves null; the tab stays dirty. */
async function reportFailed(
  path: string,
  err: unknown,
  t: Strings,
): Promise<null> {
  const lines = [
    fill(t.saveFailedMessage, { name: basename(path) }),
    /read-only|permission denied/i.test(errorText(err))
      ? t.saveReadOnlyHint
      : explainError(err, t),
  ];
  await showMessage(lines.join("\n"), {
    title: t.saveFailedTitle,
    tone: "error",
  });
  return null;
}

/** Writing a document's file, or saying why it couldn't, and a draft's
 *  first file (or a document's new one) adopted by its tab. */
export function useFileWrites({
  tabState,
  t,
  imageFolder,
}: {
  tabState: TabState;
  t: Strings;
  imageFolder: string;
}) {
  const { liveTabs, updateTab } = tabState;
  // Writes a document, or says why it couldn't and resolves null; the tab
  // stays dirty, so nothing is lost. A tracked document's file gets its
  // original, its changes going beside it; `from` is where it was tracked.
  // Text its file's encoding (Windows' GBK) can't hold is written as UTF-8
  // only if the user says so: never with stand-ins, never unasked. Told no,
  // autosave leaves the file be (the tab stays unsaved, its encoding shown)
  // until the user saves it themselves, which asks again.
  const keptEncoding = useRef(new Set<string>());
  const writeOrReport = useCallback<WriteOrReport>(
    async (path, content, disk, expect, from = path, auto = false) => {
      let format = disk;
      for (;;) {
        try {
          const written = await writeDocument(
            path,
            fileTextFor(from, content),
            format,
            expect,
          );
          if (written.kind === "saved")
            await writeRevisions(written.path, content, from);
          return written;
        } catch (err) {
          const utf8 = convertedToUtf8({ content, disk: format })?.disk;
          if (!utf8 || errorCode(errorText(err)) !== "notInEncoding")
            return reportFailed(path, err, t);
          if (auto && keptEncoding.current.has(path)) return null;
          const convert = await showConfirm(
            `${fill(t.saveFailedMessage, { name: basename(path) })}\n${t.errorNotInEncoding}`,
            {
              title: t.saveFailedTitle,
              okLabel: t.encodingConvertToUtf8,
              cancelLabel: t.cancel,
            },
          );
          if (!convert) {
            keptEncoding.current.add(path);
            return null;
          }
          keptEncoding.current.delete(path);
          format = utf8;
        }
      }
    },
    [t],
  );

  // A draft's first file, or a document's new one: written, its images
  // brought along, and the tab pointed at it. The model has the path at
  // once, so an autosave right behind this one doesn't save it again.
  // `claimed`: `picked` was just made for it (createTextFile), so it is new.
  const adoptFile = useCallback(
    async (
      tab: DocTab,
      picked: string,
      auto: boolean,
      claimed = false,
    ): Promise<boolean> => {
      // Saved over a file already there: not a new one to plugins.
      const existed = !claimed && (await fileExists(picked));
      // Its own line endings go along to the new file, in UTF-8.
      const first = await writeOrReport(
        picked,
        tab.content,
        tab.disk && asUtf8(tab.disk),
        null,
        tab.path,
      );
      if (first?.kind !== "saved") return false;
      let { disk } = first;
      void session.addRecentFile(picked);
      if (!existed) announceFileCreated(picked);
      // Pasted images in a first-saved draft move into its image folder with
      // relative paths; saved to another folder, relative images are copied.
      let { content } = tab;
      try {
        const migration = await migrateDraftImages(
          picked,
          tab.content,
          imageFolder,
          tab.path,
        );
        if (migration.migrated) {
          const again = await writeDocument(
            picked,
            migration.content,
            disk,
            disk.version,
          );
          if (again.kind === "saved") {
            content = migration.content;
            disk = again.disk;
          }
        }
        if (migration.failed.length > 0) {
          void showMessage(
            `${t.imageMigrationFailedMessage}\n${migration.failed.join("\n")}`,
            {
              title: t.imageMigrationFailedTitle,
              tone: "warning",
            },
          );
        }
      } catch (err) {
        console.error("[image-migration] failed:", err);
      }
      // Typing during an autosave stays, its pictures pointed where they
      // moved to as well: the editor loads the rewritten text either way.
      const live = liveTabs().find((tb) => tb.id === tab.id)?.content;
      const shown =
        live === undefined || live === tab.content
          ? content
          : movedPictures(tab.content, content, live);
      const patch: Partial<DocTab> = {
        path: picked,
        importedFrom: undefined,
        savedContent: content,
        disk,
        ...(shown !== (live ?? tab.content)
          ? { content: shown, reloadKey: tab.reloadKey + 1 }
          : {}),
      };
      updateTab(tab.id, patch);
      // Its past conversations follow it to the new name.
      if (tab.path) moveConversations(tab.path, picked);
      emitPluginEvent("didSave", {
        path: picked,
        text: content,
        trigger: auto ? "auto" : "manual",
      });
      if (!auto) emitPluginEvent("activity", { kind: "saved" });
      return true;
    },
    [updateTab, liveTabs, t, imageFolder, writeOrReport],
  );

  return { writeOrReport, adoptFile };
}

/** File > Save to a document's own file: asking first when it changed on
 *  disk, letting plugins change the text, and keeping the tab in step. A
 *  tracked document's original that moves is written at once as well. */
export function useSaveToPath({
  tabState,
  t,
  writeOrReport,
  serialized,
}: {
  tabState: TabState;
  t: Strings;
  writeOrReport: WriteOrReport;
  serialized: Serialized;
}) {
  const { liveTabs, updateTab } = tabState;
  // Into the model at once, so a save right behind this one writes over
  // this write's version.
  const commitSaved = useCallback(
    (tabId: string, content: string, disk: TabDisk, auto: boolean) => {
      const tab = liveTabs().find((tb) => tb.id === tabId);
      if (tab?.path)
        placesSaved(tab.path, tab.disk?.version ?? null, disk.version);
      updateTab(tabId, { savedContent: content, disk });
      // Plugins listening for saves (version history) are told.
      emitPluginEvent("didSave", {
        path: tab?.path ?? "",
        text: content,
        trigger: auto ? "auto" : "manual",
      });
      if (!auto) emitPluginEvent("activity", { kind: "saved" });
    },
    [updateTab, liveTabs],
  );

  // What the user says to a save the disk refused: write anyway (over the
  // version now there), or not ("conflict"), having taken the disk's text
  // or kept the tab's. `auto`: the prompt starts on Cancel, since the user
  // didn't ask to save.
  const askOverConflict = useCallback(
    async (
      tabId: string,
      path: string,
      refused: Exclude<WriteResult, { kind: "saved" }>,
      auto: boolean,
    ): Promise<{ overwrite: TabDisk["version"] | null } | "conflict"> => {
      if (refused.kind === "gone") {
        const recreate = await showConfirm(t.fileGoneOnDiskMessage, {
          title: t.fileGoneOnDiskTitle,
          okLabel: t.fileGoneOnDiskRecreate,
          cancelLabel: t.cancel,
          focusCancel: auto,
        });
        return recreate ? { overwrite: null } : "conflict";
      }
      // Overwrite it with this text, or take the other text instead.
      const choice = await showChoice(t.fileChangedOnDiskMessage, {
        title: t.fileChangedOnDiskTitle,
        okLabel: t.fileChangedOnDiskOverwrite,
        altLabel: t.fileChangedOnDiskReload,
        cancelLabel: t.cancel,
        focusCancel: auto,
      });
      if (choice === "ok") return { overwrite: refused.version };
      if (choice === "alt") {
        const disk = await readDocument(path).catch(() => null);
        const live = liveTabs().find((tb) => tb.id === tabId);
        if (disk && live)
          takeDiskText(live, disk.content, disk.disk, liveTabs, updateTab);
      }
      return "conflict";
    },
    [liveTabs, updateTab, t],
  );

  // A save writes only over the version the tab holds: a file another app
  // changed or removed since is asked about, never written over. The tab's
  // path is read once, right before each write; a file the app moved while
  // this waited (the tree, a plugin) is followed there by the backend.
  const saveToPath = useCallback(
    async (tabId: string, auto: boolean): Promise<SaveOutcome> => {
      const tab = liveTabs().find((tb) => tb.id === tabId);
      if (!tab?.path) return "skipped";
      // Changed by a plugin: what the editor now holds, as it writes files;
      // with no rendered editor (source mode), the plugin's text, which the
      // tab takes too.
      const changed = await beforeSave(
        tab.path,
        tab.content,
        auto ? "auto" : "manual",
      );
      const now = liveTabs().find((tb) => tb.id === tabId);
      if (!now?.path) return "skipped";
      const content =
        changed === null || changed.inEditor ? now.content : changed.text;
      if (changed && !changed.inEditor) updateTab(tabId, { content });
      let expect = now.disk?.version ?? null;
      for (;;) {
        const at = liveTabs().find((tb) => tb.id === tabId);
        if (!at?.path) return "skipped";
        const written = await writeOrReport(
          at.path,
          content,
          at.disk,
          expect,
          at.path,
          auto,
        );
        if (!written) return "failed";
        if (written.kind === "saved") {
          commitSaved(tabId, content, written.disk, auto);
          return "saved";
        }
        const answer = await askOverConflict(tabId, at.path, written, auto);
        if (answer === "conflict") return "conflict";
        expect = answer.overwrite;
      }
    },
    [liveTabs, updateTab, writeOrReport, commitSaved, askOverConflict],
  );

  // A tracked document's original moved with nothing unsaved in it: its file
  // follows at once, as a save would write it.
  useEffect(() => {
    setTrackedWriter((path) => {
      const tab = liveTabs().find((tb) => tb.path === path);
      if (!tab || tabIsDirty(tab)) return;
      void serialized(tab.id, async () => {
        const written = await writeOrReport(
          path,
          tab.content,
          tab.disk,
          tab.disk?.version ?? null,
          path,
          true,
        );
        if (written?.kind === "saved")
          commitSaved(tab.id, tab.content, written.disk, true);
      });
    });
    return () => setTrackedWriter(null);
  }, [liveTabs, serialized, writeOrReport, commitSaved]);

  return saveToPath;
}

/**
 * Lets onWillSave plugins change the text to save, put into the rendered
 * editor first as one undo step so what is saved is what shows. Null when
 * unchanged; `inEditor` false when no rendered editor took it.
 */
async function beforeSave(
  path: string,
  text: string,
  trigger: "manual" | "auto",
): Promise<{ text: string; inEditor: boolean } | null> {
  // Plugins change Markdown on save; a plain text file is kept as typed.
  if (!hasWillSave() || !isDocumentName(path)) return null;
  const changed = await runWillSave(path, text, trigger);
  if (changed === text) return null;
  const doc = openDocumentAt(path);
  return {
    text: changed,
    inEditor: !!doc?.replaceText(changed, doc.revision()),
  };
}

/** A picture's address in Markdown or HTML. */

const PICTURE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*\bsrc=["']([^"']+)/g;
const pictures = (text: string) =>
  [...text.matchAll(PICTURE)].map((m) => m[1] ?? m[2]);

/** `live` with each picture `before` had pointed where `after` points it:
 *  the addresses a save moved, applied to text typed since. */
export function movedPictures(before: string, after: string, live: string) {
  const from = pictures(before);
  const to = pictures(after);
  if (from.length !== to.length) return live;
  let out = live;
  from.forEach((src, i) => {
    if (src !== to[i]) out = out.split(src).join(to[i]);
  });
  return out;
}
