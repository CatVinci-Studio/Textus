import { useEffect } from "react";
import { useLatest } from "../../platform/utils/hooks/useLatest";
import {
  documentDrop,
  setDocumentDrop,
  type DraggedFile,
} from "../../ui/controls/document-drop";
import { showMessage } from "../../ui/controls/app-dialog";
import { filesDropAsContents, isMobileApp } from "../../platform/capabilities";
import { fill } from "../../platform/i18n/fill";
import type { Strings } from "../../platform/i18n/strings";
import { basename } from "../../platform/utils/path";
import { explainError } from "../../platform/utils/error-explain";
import { watchFilesFromApps } from "../files-from-apps";
import { isFolder } from "../window-file-events";
import type { OpenOptions } from "../useFileOpening";
import { fileDropOnDocuments } from "./file-drop-session";
import { windowTabs } from "../../ui/layout/store";
import type { DocTab } from "../../editor/document/doc-tabs";
import { watchSystemDrags, type DragHeld } from "./finder-drag";
import { treeFileDrop, type RowsBack } from "../../panels/files/tree-file-drop";

/** The tree's own rows, out with the system's drag and come back, and
 *  whether the copy key is held; undefined for a file manager's. */
const rowsBack = (
  files: readonly DraggedFile[],
  held: DragHeld,
): RowsBack | undefined =>
  files.length > 0 && files.every((file) => !file.fromSystem)
    ? { copy: held.copy }
    : undefined;

interface FileDropInput {
  openFile: (path: string, open?: OpenOptions) => Promise<void>;
  openPathInTab: (path: string, open?: OpenOptions) => Promise<void>;
  openFolder: (path: string) => void;
  /** The folder open in the sidebar; null with none. */
  folder: string | null;
  t: Strings;
}

/** Opens a dropped file, as File › Open would; what can't be read as text
 *  is a folder, opened in the sidebar, or a file that opens nothing. */
function opener(openFolder: (path: string) => void) {
  return (path: string, open: () => Promise<void>) =>
    open().catch(async () => {
      if (await isFolder(path)) openFolder(path);
    });
}

/**
 * Files dragged over the window - from the sidebar, or from a file
 * manager - put into the document where they are let go, or opened there
 * (file-drop-session.ts).
 */
export function useFileDrops(input: FileDropInput): void {
  // Read as a drag arrives: the callbacks are new whenever the tab in front
  // changes (a click in another island), and listening to the system's
  // drags again for each cost four listens and four unlistens over IPC.
  const latest = useLatest(input);
  useEffect(() => {
    const openFolder = (path: string) => latest.current.openFolder(path);
    const openFile = (path: string, open?: OpenOptions) =>
      latest.current.openFile(path, open);
    const openPathInTab = (path: string, open?: OpenOptions) =>
      latest.current.openPathInTab(path, open);
    const opened = opener(openFolder);
    setDocumentDrop(
      fileDropOnDocuments({
        // Only the first from a file manager may take an untouched draft's
        // place, as before.
        open: (path, drop, first, fromSystem) =>
          opened(path, () =>
            fromSystem && first && drop.zone === "center"
              ? openFile(path, { drop })
              : openPathInTab(path, { drop }),
          ),
        openFolder,
        // As File › Open finds a file already open (useFileOpening).
        tabOf: (path) =>
          windowTabs<DocTab>().find(
            (tab) => tab.path === path || tab.importedFrom === path,
          )?.id ?? null,
        linkRoot: () => latest.current.folder,
        hints: () => ({
          image: latest.current.t.fileDropInsertImage,
          link: latest.current.t.fileDropInsertLink,
        }),
        failed: (path, err) => {
          const { t } = latest.current;
          void showMessage(
            `${fill(t.fileDropFailed, { name: basename(path) })}\n${explainError(err, t)}`,
            { tone: "error" },
          );
        },
      }),
    );
    if (filesDropAsContents || isMobileApp) return () => setDocumentDrop(null);
    const stop = watchSystemDrags(
      {
        // Over the file tree, copied in there with a folder open, or the
        // tree's own rows brought back moved or copied there
        // (useTreeFileDrop); else over the documents.
        over: (files, at, held) => {
          const back = rowsBack(files, held);
          if (treeFileDrop()?.over(files, at.x, at.y, back))
            documentDrop()?.leave();
          else {
            treeFileDrop()?.leave();
            documentDrop()?.over(files, at.x, at.y, held.shift);
          }
        },
        leave: () => {
          treeFileDrop()?.leave();
          documentDrop()?.leave();
        },
        drop: (files, at, held) => {
          const back = rowsBack(files, held);
          if (treeFileDrop()?.drop(files, at.x, at.y, back)) {
            documentDrop()?.leave();
            return;
          }
          if (back) {
            documentDrop()?.drop(files, at.x, at.y, held.shift);
            return;
          }
          if (documentDrop()?.drop(files, at.x, at.y, held.shift)) return;
          // Off the documents (the window's bar, the sidebar with no
          // folder open): opened, one after another, so the tabs keep the
          // order dropped.
          void (async () => {
            for (const [i, file] of files.entries())
              if (file.isDir) openFolder(file.path);
              else
                await opened(file.path, () =>
                  i === 0 ? openFile(file.path) : openPathInTab(file.path),
                );
          })();
        },
      },
      isFolder,
    );
    return () => {
      stop();
      setDocumentDrop(null);
    };
  }, [latest]);
  useEffect(() => {
    if (filesDropAsContents)
      return watchFilesFromApps((path) => latest.current.openPathInTab(path));
  }, [latest]);
}
