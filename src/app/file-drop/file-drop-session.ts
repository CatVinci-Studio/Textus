import {
  fileRooms,
  type DocumentDrop,
  type DraggedFile,
  type FileDropTarget,
  type FileRoom,
} from "../../engine/controls/document-drop";
import {
  barDropAt,
  dropGeometry,
  dropTargetAt,
  type DropGeometry,
  type DropTarget,
} from "../../engine/layout/drop-zones";
import { paneOf, shownIsland, windowLayout } from "../../engine/layout/store";
import { paneById } from "../../engine/layout/tree";
import { entryDwell } from "../../engine/drag/drop-intent";
import { anchorAt } from "../../engine/layout/drop-slot";
import { setIncomingTab } from "../../engine/controls/tabs/incoming-tab";
import { fs } from "../../platform/ipc";
import { basename } from "../../utils/path";
import { isDocumentName } from "../../files/document-name";
import { dropClaimed } from "../../plugins/contributions/drop-handlers";
import { arrivalPreview } from "../islands/split-drop";
import {
  fileAction,
  fileKindOf,
  type DropPlace,
  type FileAction,
  type FileKind,
} from "./drop-route";
import { droppedMarkdown } from "./dropped-markdown";

type Size = { width: number; height: number };

export interface FileDropWiring {
  /** Opens `path` where it was let go; `first`: the first of the drop.
   *  Settled once it has opened, or failed to. */
  open(
    path: string,
    target: DropTarget,
    first: boolean,
    fromSystem: boolean,
  ): Promise<void>;
  openFolder(path: string): void;
  /** The tab `path` is already open in, in this window; null if none. */
  tabOf(path: string): string | null;
  /** Where the folder's links resolve; null with no folder open. */
  linkRoot(): string | null;
  hints(): { image: string; link: string };
  failed(path: string, err: unknown): void;
}

/** One file of a drop, and what it does there. */
interface Planned {
  file: DraggedFile;
  kind: FileKind;
  action: FileAction;
  /** Whether Textus itself can put it in, should its plugin decline. */
  own: boolean;
}

/** Where in island `pane`'s row a tab opening there stands: slot `index`
 *  among all its tabs, or none from the body (at the end; a tab already
 *  there stays where it is). */
interface Slot {
  pane: string;
  index?: number;
}

/** Where (x, y) is: a tab row (opens in that island), a document's edge
 *  (split, by a file's narrow bands) or its body; null off the documents.
 *  `held`: the place aimed at until now. `slot`: where in which row a tab
 *  opening there would stand, when the island has a row. */
function placeAt(
  x: number,
  y: number,
  geometry: DropGeometry,
  held: DropTarget | null,
): {
  place: DropPlace;
  target: DropTarget;
  slot: Slot | null;
} | null {
  const bar = barDropAt(x, y, "", geometry);
  const front = bar && shownIsland(bar.pane)?.front;
  if (bar && front)
    return {
      place: "bar",
      target: { zone: "center", tabId: front, rect: bar.rect },
      slot: { pane: bar.pane, index: bar.index },
    };
  const target = dropTargetAt(x, y, geometry, "file", held);
  if (!target) return null;
  if (target.zone !== "center") return { place: "edge", target, slot: null };
  const pane = paneOf(windowLayout(), target.tabId);
  const row = geometry.bars.find((b) => b.pane === pane)?.row;
  return { place: "body", target, slot: row && pane ? { pane } : null };
}

/**
 * Files dragged over the documents, from the sidebar or a file manager:
 * by where the pointer is and what each file is (drop-route.ts), room
 * opens between a document's blocks for what goes in (file-rooms.ts), or
 * the islands make room where it opens (arrivalPreview).
 */
export function fileDropOnDocuments(wiring: FileDropWiring): DocumentDrop {
  const arrival = arrivalPreview();
  let geometry: DropGeometry | null = null;
  /** The place the drag aims at, held a little past its line
   *  (dropTargetAt), so the drop lands where the last move showed. */
  let aimed: DropTarget | null = null;
  /** The slot in a row the last move showed a room (or a tab seated) at:
   *  the drop opens there, whatever the window did since (the sidebar
   *  toggled, its slide still running) - never a slot read anew. */
  let shownSlot: Slot | null = null;
  /** Pictures' sizes, read from their files once a drag; null: unknown. */
  const sizes = new Map<string, Size | null>();
  let last: {
    files: readonly DraggedFile[];
    x: number;
    y: number;
    shift: boolean;
  } | null = null;
  /** The pointer has been on a document since it came onto them: until
   *  then the edge it crossed to get there waits for the pointer to rest on
   *  it (entryDwell). Passing over it, the islands made room and took it
   *  back, a flash in each. */
  let inside = false;
  const entry = entryDwell();
  let resting: ReturnType<typeof setTimeout> | undefined;

  const plan = (
    files: readonly DraggedFile[],
    x: number,
    y: number,
    shift: boolean,
  ) => {
    // Read afresh while the islands show no room for the drop: the
    // window may have changed under the drag (the sidebar toggled, a
    // resize). Held while they do, so the room never moves the target.
    if (!arrival.previewing()) geometry = null;
    geometry ??= dropGeometry();
    const lead = files.find((file) => !file.isDir);
    const openTab = (lead && wiring.tabOf(lead.path)) ?? "";
    let at = placeAt(x, y, geometry, aimed);
    clearTimeout(resting);
    if (at?.place === "edge" && !inside) {
      const { target } = at;
      const rest = entry.settle(
        `${target.whole ? "whole" : target.tabId}:${target.zone}`,
        x,
        y,
      );
      if (rest.again !== undefined) {
        resting = setTimeout(() => {
          if (last) drop.over(last.files, last.x, last.y, last.shift);
        }, rest.again);
        at = null;
      }
    } else entry.reset();
    inside = !!at;
    aimed = at?.place === "bar" ? null : (at?.target ?? null);
    if (!at) return null;
    const doc: FileDropTarget | null =
      at.place === "body"
        ? (fileRooms()?.targetIn(at.target.tabId) ?? null)
        : null;
    const planned: Planned[] = files.map((file) => {
      const kind = fileKindOf(file.path, file.isDir, (p) =>
        isDocumentName(basename(p)),
      );
      const claimed =
        kind !== "folder" && dropClaimed(basename(file.path), kind);
      // A link is written from the document's own place; a picture from a
      // file manager is kept with a draft's until it is saved.
      const own =
        !!doc && (!!doc.docPath || (!!file.fromSystem && kind === "image"));
      const canInsert = !!doc && (claimed || own);
      const action = fileAction(kind, {
        place: at.place,
        shift,
        canInsert,
        claimed,
      });
      return { file, kind, action, own };
    });
    return { ...at, planned, openTab: openTab || null };
  };

  const sizeOf = (path: string): Size | null => {
    if (!sizes.has(path)) {
      sizes.set(path, null);
      void fs
        .pictureSize(path)
        .then((size) => {
          if (!size || !sizes.has(path)) return;
          sizes.set(path, size);
          // The room takes the picture's shape as soon as it is known.
          if (last) drop.over(last.files, last.x, last.y, last.shift);
        })
        .catch(() => {});
    }
    return sizes.get(path) ?? null;
  };

  const roomFor = ({ file, kind }: Planned): FileRoom => {
    const hints = wiring.hints();
    return kind === "image"
      ? { kind: "image", size: sizeOf(file.path), hint: hints.image }
      : { kind: "link", hint: hints.link };
  };

  const clearAll = () => {
    fileRooms()?.clear();
    arrival.clear();
    setIncomingTab(null);
  };

  const reset = () => {
    clearTimeout(resting);
    entry.reset();
    geometry = null;
    aimed = null;
    shownSlot = null;
    last = null;
    inside = false;
    sizes.clear();
  };

  const drop: DocumentDrop = {
    over(files, x, y, shift) {
      last = { files, x, y, shift };
      shownSlot = null;
      const now = plan(files, x, y, shift);
      if (!now) {
        clearAll();
        return false;
      }
      const going = now.planned.filter((p) => p.action === "insert");
      if (going.length) {
        // Its island shown as it is, not making room for a tab.
        arrival.clear();
        setIncomingTab(null);
        const tab = now.target.tabId;
        if (fileRooms()?.show(tab, x, y, going.map(roomFor))) return true;
      }
      fileRooms()?.clear();
      const opening = now.planned.filter((p) => p.action === "open");
      // Opening in the island: their places in the row, the document still
      // showing - one file already open moved to its place, else a room
      // for each, the tabs that move faded where they are; on an edge, the
      // islands make room. A folder alone opens in the sidebar: no room for
      // it here.
      const { slot, openTab } = now;
      const tabs = opening.map((p) => wiring.tabOf(p.file.path));
      const seated =
        opening.length === 1 && tabs[0] === openTab ? openTab : null;
      if (slot && seated) {
        setIncomingTab(null);
        arrival.seat(seated, slot.pane, slot.index);
        shownSlot = slot;
      } else if (slot && opening.length) {
        shownSlot = slot;
        arrival.clear();
        arrival.fade(tabs.filter((id): id is string => !!id));
        setIncomingTab({
          pane: slot.pane,
          index:
            slot.index ??
            paneById(windowLayout().root, slot.pane)?.tabs.length ??
            0,
          titles: opening.map((p) => basename(p.file.path)),
        });
      } else {
        setIncomingTab(null);
        if (opening.length) arrival.show(x, y, now.target);
        else arrival.clear();
      }
      return true;
    },
    leave() {
      clearAll();
      reset();
    },
    drop(files, x, y, shift) {
      // Let go on an edge, it splits there, passed over or not.
      inside = true;
      const now = plan(files, x, y, shift);
      setIncomingTab(null);
      if (!now) {
        reset();
        clearAll();
        return false;
      }
      const of = (action: FileAction) =>
        now.planned.filter((p) => p.action === action);
      const going = of("insert");
      const opening = of("open");
      // The slot its row showed, where that row is still the one let go on.
      const slot =
        shownSlot && now.slot?.pane === shownSlot.pane ? shownSlot : now.slot;
      const where = {
        tabId: now.target.tabId,
        x,
        y,
        rooms: going.map(roomFor),
      };
      reset();
      const target = opening.length
        ? (arrival.take(x, y, now.target) ?? now.target)
        : (arrival.clear(), now.target);
      // One after another, only the first taking an untouched draft's
      // place. Onto a row, the last first, each right after the same tab,
      // so they stand in the order dropped where the slot was shown
      // (drop-slot.ts), whichever were open already and where.
      const open = async (planned: Planned[]) => {
        const row = slot && paneById(windowLayout().root, slot.pane)?.tabs;
        if (slot?.index === undefined || !row) {
          for (const [i, { file }] of planned.entries())
            await wiring.open(file.path, target, i === 0, !!file.fromSystem);
          return;
        }
        const moving = planned.flatMap((p) => wiring.tabOf(p.file.path) ?? []);
        const after = anchorAt(row, slot.index, moving);
        for (const [i, { file }] of [...planned.entries()].reverse())
          await wiring.open(
            file.path,
            { ...target, after },
            i === 0,
            !!file.fromSystem,
          );
      };
      for (const { file } of of("folder")) wiring.openFolder(file.path);
      if (!going.length) {
        void open(opening);
        return true;
      }
      const root = wiring.linkRoot();
      /** Claimed by a plugin that then gave nothing, where Textus can't put
       *  them in either: opened instead of lost. */
      const declined: Planned[] = [];
      const produce = async (doc: FileDropTarget) => {
        // In order, one after another: a name asked for, or a copy
        // numbered, is the next file's to see.
        const markdown: string[] = [];
        for (const planned of going) {
          const { file, kind } = planned;
          const fromSystem = !!file.fromSystem;
          const md = await droppedMarkdown(
            { path: file.path, kind, fromSystem },
            doc,
            root,
          ).catch((err: unknown) => {
            wiring.failed(file.path, err);
            return undefined;
          });
          if (md) markdown.push(md);
          else if (md === null && !planned.own) declined.push(planned);
        }
        return markdown;
      };
      // What goes in first, while its document is in front; then what
      // opens. The document gone meanwhile: what would have gone in opens.
      void (fileRooms()?.fill(produce, where) ?? Promise.resolve(false)).then(
        (filled) => {
          if (!filled) fileRooms()?.clear();
          void open(
            filled ? [...declined, ...opening] : [...going, ...opening],
          );
        },
      );
      return true;
    },
  };
  return drop;
}
