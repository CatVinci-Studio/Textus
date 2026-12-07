import {
  closeSplit,
  paneOf,
  previewSplit,
  setSplitLayout,
  windowLayout,
  placeOnArrival,
  withRoom,
} from "../../ui/layout/store";
import {
  joined,
  moveTab,
  splitOff,
  type SplitLayout,
} from "../../ui/layout/ops";
import { paneById, paneWithTab } from "../../ui/layout/tree";
import { anchorAt, indexAfter } from "../../ui/layout/drop-slot";
import {
  dropGeometry,
  dropTargetAt,
  type DropGeometry,
  type DropTarget,
} from "../../ui/layout/drop-zones";
import "./split-drop.css";
import { transientStyle } from "../../ui/tokens/appearance";
import type { NoRoom } from "../../ui/frame/frame-store";
import { sayNoRoom } from "../menu/split-here";

/**
 * The layout once `tabId` is dropped at `target`: on an island's edge, in a
 * new island on that side of it (on the split's outer edge, beside all of
 * them); in its middle, in that island. Undefined: the drop changes
 * nothing.
 */
function dropLayout(
  now: SplitLayout,
  tabId: string,
  target: DropTarget,
): SplitLayout | null | undefined {
  return dropPlan(now, tabId, target).next;
}

/** dropLayout, and whether an edge's new island was refused for want of
 *  room (withRoom): said when the tab is let go. */
export function dropPlan(
  now: SplitLayout,
  tabId: string,
  target: DropTarget,
): { next: SplitLayout | null | undefined; noRoom: NoRoom } {
  const none = { next: undefined, noRoom: false as const };
  if (target.whole && target.zone !== "center") {
    const { next, noRoom } = withRoom(splitOff(now, tabId, null, target.zone));
    // No room beside them all: as on the edge of the island under it.
    if (noRoom) return dropPlan(now, tabId, { ...target, whole: false });
    return { next: next ?? undefined, noRoom };
  }
  const pane = paneOf(now, target.tabId);
  if (pane === null) return none;
  const others = paneById(now.root, pane)?.tabs.some((id) => id !== tabId);
  // Onto its row, at the slot it was let go at; elsewhere in the island,
  // at the row's end, a tab already there staying put.
  const join =
    target.after !== undefined
      ? moveTab(
          now,
          tabId,
          pane,
          indexAfter(paneById(now.root, pane)?.tabs ?? [], tabId, target.after),
        )
      : pane === paneOf(now, tabId)
        ? undefined
        : moveTab(now, tabId, pane);
  if (target.zone === "center") return { next: join, noRoom: false };
  // An island's only tab dropped on its own edge stays where it is.
  if (!others) return none;
  // No room for another island: it joins this one instead.
  const { next, noRoom } = withRoom(splitOff(now, tabId, pane, target.zone));
  return { next: next ?? join, noRoom };
}

/** Commits a layout dropLayout gave. */
export function commitDrop(next: SplitLayout | null | undefined): void {
  if (next) setSplitLayout(next);
  else if (next === null) closeSplit();
}

/** Puts `tabId` where it was dropped (dropLayout): at once for a tab of
 *  the window, else as it arrives (placeOnArrival), never first drawn in
 *  the pane in use. */
export function splitForDrop(
  tabId: string,
  target: DropTarget,
  arriving = false,
): void {
  if (arriving)
    placeOnArrival(tabId, (now) => {
      const { next, noRoom } = dropPlan(now, tabId, target);
      sayNoRoom(noRoom);
      return next ?? now;
    });
  else {
    const { next, noRoom } = dropPlan(windowLayout(), tabId, target);
    sayNoRoom(noRoom);
    commitDrop(next);
  }
}

/** The tab something on its way in stands as, in the preview of where it
 *  will open. */
const ARRIVING = "drop:arriving";

/**
 * Where tab `tabId` lands in `shown`, dashed: a new island of its own is
 * only its room (no row), a slot in another island's row only its outline.
 * `room` and `row` say which pane each is.
 */
/** A room comes in with a short fade where it is first shown; from one
 *  place to the next the clock glides it (it is the island, or the slot). */
const ROOM_IN = "animation: motion-fade-in var(--dur-instant) var(--ease-out);";

export function roomMarks(
  shown: SplitLayout | null,
  tabId: string,
): { rules: string[]; room: string | null; row: string | undefined } {
  const pane = shown && paneWithTab(shown.root, tabId);
  if (!pane) return { rules: [], room: null, row: undefined };
  if (pane.tabs.length === 1) {
    const id = CSS.escape(pane.id);
    return {
      rules: [
        `section.island[data-pane-id="${id}"] { background: var(--drop-room-island) center / 100% 100% no-repeat !important; box-shadow: none !important; ${ROOM_IN} }`,
        `section.island[data-pane-id="${id}"] > * { visibility: hidden; }`,
        `.island-row[data-pane-id="${id}"] { visibility: hidden; }`,
      ],
      room: pane.id,
      row: undefined,
    };
  }
  const slot = `.tab-pill[data-tab="${CSS.escape(tabId)}"]`;
  return {
    rules: [
      `${slot} { background: var(--drop-room-slot) center / 100% 100% no-repeat !important; box-shadow: none !important; ${ROOM_IN} }`,
      `${slot}::before, ${slot}::after { display: none !important; }`,
      `${slot} > * { visibility: hidden; }`,
    ],
    room: null,
    row: pane.id,
  };
}

/**
 * Something not yet a tab of this window dragged over its documents - a
 * file from the sidebar, a tab from another window: the islands make room
 * where it will open, as for a tab pulled within the window (pullTab).
 * Tested against the layout the drag found (DropGeometry).
 */
export function arrivalPreview() {
  let geometry: DropGeometry | null = null;
  let shown: string | null = null;
  let style: HTMLStyleElement | null = null;
  const mark = (layout: SplitLayout | null, tabId = ARRIVING) => {
    const { rules, row } = roomMarks(layout, tabId);
    // A tab of the window marks only its slot in a row, never a room.
    if (!rules.length || (tabId !== ARRIVING && row === undefined)) {
      style?.remove();
      style = null;
      return;
    }
    style ??= transientStyle();
    style.textContent = rules.join("\n");
  };
  let faded: HTMLStyleElement | null = null;
  const clear = () => {
    shown = null;
    mark(null);
    fade([]);
    previewSplit(null);
  };
  /** Tabs of the window a drop moves while rooms stand for them: faded
   *  where they are, as a pulled tab's place before it leaves. */
  const fade = (tabIds: readonly string[]) => {
    const text = tabIds
      .map((id) => `.tab-pill[data-tab="${CSS.escape(id)}"] { opacity: 0.4; }`)
      .join("\n");
    if (!text) {
      faded?.remove();
      faded = null;
      return;
    }
    faded ??= transientStyle();
    if (faded.textContent !== text) faded.textContent = text;
  };
  return {
    fade,
    /** Whether the islands show a layout made for the drag. */
    previewing: () => shown !== null,
    /** Where a drop at (x, y) lands, shown; null off the documents. `at`:
     *  the place already found there (a tab row's island). */
    show(x: number, y: number, at?: DropTarget | null): DropTarget | null {
      geometry ??= dropGeometry();
      const target = at !== undefined ? at : dropTargetAt(x, y, geometry);
      const key = target
        ? `${target.whole ? "whole" : target.tabId}:${target.zone}`
        : null;
      if (key === shown) return target;
      shown = key;
      const layout = target
        ? (dropLayout(windowLayout(), ARRIVING, target) ?? null)
        : null;
      mark(layout);
      previewSplit(layout);
      return target;
    },
    /** Tab `tabId`, already open, shown where a drop lands it in island
     *  `pane`'s row: at slot `index` (among all its tabs, as shown), or
     *  (none) at the row's end - where it is, in that row already. Its slot an outline, as a pulled tab's. */
    seat(tabId: string, pane: string, index?: number) {
      const key = `seat:${tabId}:${pane}:${index}`;
      if (key === shown) return;
      shown = key;
      const now = windowLayout();
      const row = paneById(now.root, pane)?.tabs ?? [];
      const stays = index === undefined && paneOf(now, tabId) === pane;
      // Its place among the others: right after the tab before the slot.
      const among =
        index === undefined
          ? row.length
          : indexAfter(row, tabId, anchorAt(row, index, [tabId]));
      const layout = stays ? null : joined(now, tabId, pane, among);
      mark(layout ?? now, tabId);
      previewSplit(layout);
    },
    /** Nothing shown; the layout the drag found kept for a drop that
     *  follows at once. */
    clear() {
      clear();
      const was = geometry;
      window.setTimeout(() => {
        if (geometry === was) geometry = null;
      }, 0);
    },
    /** Where a drop at (x, y) lands, the preview gone. */
    take(x: number, y: number, at?: DropTarget | null): DropTarget | null {
      const target =
        at !== undefined ? at : dropTargetAt(x, y, geometry ?? dropGeometry());
      geometry = null;
      clear();
      return target;
    },
  };
}
