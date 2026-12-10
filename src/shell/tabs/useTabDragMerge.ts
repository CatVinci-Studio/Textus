import { dragPillLook } from "./drag-pill-look";
import { scaledPx } from "../../ui/tokens/chrome-scale";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { listenToThisWindow, unlistenAll } from "../../platform/events";
import { thisWindow } from "../../platform/this-window";
import type { Strings } from "../../platform/i18n/strings";
import {
  floatingDragArgs,
  makeBlankTab,
  type DetachedTabDoc,
  type DocTab,
} from "../../editor/document/doc-tabs";
import { windowIpc } from "../../platform/ipc";
import { arrivalPreview, splitForDrop } from "../islands/split-drop";
import { dropGeometry } from "../../ui/layout/drop-zones";
import { placeOnArrival } from "../../ui/layout/store";
import { moveTab } from "../../ui/layout/ops";

// Moving tabs between windows, as drag source (handed to Rust's floating
// drag) and as merge target. Within-bar reordering lives in the tab bar.

// The drop target is a window's top strip (window bar plus tab bar), with
// headroom, not its whole body: at the interface's scale, and handed to
// Rust with a drag so both test the same strip. A tab joins another window
// only by being pulled out of its row: moving a window, even one of a single
// tab, never merges it into the window under the pointer (#828).
const TAB_ROW_HEIGHT_LOGICAL = 80;
const rowStrip = () => scaledPx(TAB_ROW_HEIGHT_LOGICAL);

interface DragHoverPreview {
  title: string;
  dirty: boolean;
  x: number;
}

/** What Rust sends while a floating tab is over this window: over its tab
 *  row (`row`), or over its documents, where it would open split. */
interface DragHover extends DragHoverPreview {
  y: number;
  row: boolean;
}

export function useTabDragMerge(opts: {
  /** A handed-off document must carry the edit the editor's debounce still
   *  holds. */
  liveTabs: () => DocTab[];
  t: Strings;
  removeTab: (id: string) => void;
  setTabs: Dispatch<SetStateAction<DocTab[]>>;
  setActiveTabId: (id: string) => void;
}) {
  const { liveTabs, t, removeTab, setTabs, setActiveTabId } = opts;

  // A floating tab hovering this window's tab row; x is window-local.
  const [dragHoverPreview, setDragHoverPreview] =
    useState<DragHoverPreview | null>(null);
  // This window's top-left corner in global logical points, cached for one
  // hover: the window can't move while something is dragged over it.
  const previewWinRef = useRef<{ left: number; top: number } | null>(null);
  // A tab from another window over the documents: room made where it
  // will open.
  const arrival = useMemo(() => arrivalPreview(), []);

  // A pulled-out tab leaves this window for good: Rust carries its live
  // content to wherever the mouse releases, so the drag outlives this DOM.
  const handleTabDetach = useCallback(
    async (id: string) => {
      const tab = liveTabs().find((tb) => tb.id === id);
      if (!tab) return;
      try {
        await windowIpc.startFloatingTabDrag(
          floatingDragArgs(tab, t),
          rowStrip(),
          dragPillLook(),
        );
      } catch {
        return; // drag couldn't start (unsupported platform / one already active) - keep the tab
      }
      removeTab(id);
    },
    [liveTabs, removeTab, t],
  );

  // The tab's right-click Move to New Window, on every desktop.
  const moveTabToNewWindow = useCallback(
    async (id: string) => {
      const tab = liveTabs().find((tb) => tb.id === id);
      if (!tab) return;
      try {
        await windowIpc.moveTabToNewWindow(floatingDragArgs(tab, t));
      } catch {
        return;
      }
      removeTab(id);
    },
    [liveTabs, removeTab, t],
  );

  // Where in this window a global point is, from the corner one hover
  // cached.
  const local = async (x: number, y: number) => {
    if (previewWinRef.current === null) {
      const win = thisWindow();
      const [pos, scale] = await Promise.all([
        win.outerPosition(),
        win.scaleFactor(),
      ]);
      previewWinRef.current = { left: pos.x / scale, top: pos.y / scale };
    }
    return {
      x: x - previewWinRef.current.left,
      y: y - previewWinRef.current.top,
    };
  };

  // A tab dropped on the row lands at the slot it was hovering (no hover-off
  // comes first: the preview pill turns into the real tab in one render);
  // one let go over the documents opens split there, as a tab dragged
  // within the window does.
  useEffect(() => {
    const unlisten = listenToThisWindow<
      DetachedTabDoc & { x: number; y: number; row: boolean }
    >("receive-detached-tab", (event) => {
      const { x, y, row, ...doc } = event.payload;
      const newTab = { ...makeBlankTab(), ...doc };
      const corner = previewWinRef.current;
      const at = corner && { x: x - corner.left, y: y - corner.top };
      const split = !row && at ? arrival.take(at.x, at.y) : null;
      // Onto a row: that island's, at the slot under the pointer.
      const bar =
        row && at
          ? dropGeometry().bars.find(
              (b) => at.x >= b.row.left && at.x <= b.row.right,
            )
          : undefined;
      if (bar && at) {
        const slot = bar.pills.filter((pill) => pill.center < at.x).length;
        placeOnArrival(
          newTab.id,
          (now) => moveTab(now, newTab.id, bar.pane, slot) ?? now,
        );
      }
      previewWinRef.current = null;
      setDragHoverPreview(null);
      arrival.clear();
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
      // Its island taken as it arrives, in the same update.
      if (split) splitForDrop(newTab.id, split, true);
    });
    return unlistenAll(unlisten);
  }, [arrival, setActiveTabId, setTabs]);

  // Rust sends the global cursor every tick; made window-local here.
  useEffect(() => {
    const unlisten = listenToThisWindow<DragHover | null>(
      "drag-hover",
      async (event) => {
        if (!event.payload) {
          previewWinRef.current = null;
          setDragHoverPreview(null);
          arrival.clear();
          return;
        }
        const { y, row, ...preview } = event.payload;
        const at = await local(preview.x, y);
        if (row) {
          arrival.clear();
          setDragHoverPreview({ ...preview, x: at.x });
        } else {
          setDragHoverPreview(null);
          arrival.show(at.x, at.y);
        }
      },
    );
    return unlistenAll(unlisten);
  }, [arrival, setActiveTabId, setTabs]);

  return { dragHoverPreview, handleTabDetach, moveTabToNewWindow };
}
