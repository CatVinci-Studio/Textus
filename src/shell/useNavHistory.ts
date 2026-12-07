import { useEffect, useRef } from "react";
import type { DocTab } from "../editor/document/doc-tabs";
import { modIsMeta } from "../platform/os";
import { comboFromEvent } from "../platform/utils/shortcuts";
import { bindKeys } from "../platform/utils/keys/key-router";
import {
  arriveAt,
  frontPlace,
  navHistory,
  tabPlace,
  tabScroller,
} from "../editor/nav-history";
import { goToPlace } from "../editor/reading-place";
import { ownerOf } from "../ui/scroll/scroll-owner";

/** Back: Ctrl+- on a Mac, as in Xcode and VS Code (⌘[ outdents a list item
 *  there); Alt+Left elsewhere. Forward adds Shift, or is Alt+Right. */
function stepOf(e: KeyboardEvent): -1 | 1 | null {
  if (modIsMeta()) {
    if (!e.ctrlKey || e.metaKey || e.altKey || e.code !== "Minus") return null;
    return e.shiftKey ? 1 : -1;
  }
  const combo = comboFromEvent(e);
  return combo === "alt+arrowleft" ? -1 : combo === "alt+arrowright" ? 1 : null;
}

/** Back and Forward between the places jumps left, by key and by the mouse's
 *  back and forward buttons. */
export function useNavHistory(opts: {
  tabsRef: { readonly current: readonly DocTab[] };
  activeTabId: string;
  setActiveTabId: (id: string) => void;
}): void {
  const { tabsRef, activeTabId, setActiveTabId } = opts;
  const arriving = useRef<string | null>(null);
  const shown = useRef(activeTabId);

  useEffect(() => {
    const left = shown.current;
    shown.current = activeTabId;
    if (arriving.current === activeTabId) {
      arriving.current = null;
      return;
    }
    // Its owner still holds where it was read, hidden or not.
    const place = tabPlace(left);
    if (
      place &&
      left !== activeTabId &&
      tabsRef.current.some((t) => t.id === left)
    )
      navHistory.leave(place);
  }, [activeTabId, tabsRef]);

  useEffect(() => {
    const go = (direction: -1 | 1) => {
      const alive = (id: string) => tabsRef.current.some((t) => t.id === id);
      const place = navHistory.step(direction, frontPlace(), alive);
      if (!place) return;
      // Another tab goes there as it comes to the front, in place of
      // where it was left; this one at once.
      if (place.tabId !== shown.current) {
        arriveAt(place.tabId, place.place);
        arriving.current = place.tabId;
        setActiveTabId(place.tabId);
        return;
      }
      const owner = ownerOf(tabScroller(place.tabId));
      const root = owner?.scroller.querySelector(".ProseMirror");
      if (owner && root) goToPlace(owner, root, place.place);
    };
    // A key the page left alone: a field's own Alt+arrows come first.
    const unbind = bindKeys([
      {
        test: (press) => stepOf(press.event) !== null,
        run: (press) => go(stepOf(press.event)!),
        afterPage: true,
      },
    ]);
    // The mouse's back (3) and forward (4) buttons.
    const onMouseUp = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      go(e.button === 3 ? -1 : 1);
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      unbind();
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [tabsRef, setActiveTabId]);
}
