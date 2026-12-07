import { useLayoutEffect, useSyncExternalStore } from "react";
import {
  appDrawsWindowFrame,
  platformName,
} from "../../platform/window-chrome";
import { barLayout, type BarLayout } from "./bar-layout";
import { useFullscreenMark } from "./useFullscreenMark";
import { usePhoneLayout } from "../controls/usePhoneLayout";
import { createSubscribers } from "../../platform/utils/store";
import { isPlayground } from "../../platform/capabilities";

// Whether the sidebar's column reaches the window's top, for the sidebar:
// where it doesn't, the bar covers its header's line.
let sideToTopNow = false;
const sideToTop = createSubscribers();
function publishSideToTop(next: boolean) {
  if (next === sideToTopNow) return;
  sideToTopNow = next;
  sideToTop.publish();
}
export function useSideToTop(): boolean {
  return useSyncExternalStore(sideToTop.subscribe, () => sideToTopNow);
}

/**
 * This window's bar (barLayout), published on <html> for the styles:
 * data-bar-rows; data-menu-in-rail while the app menu sits in the rail's
 * column; data-side-to-top and data-rail-to-top while those columns reach
 * the window's top.
 */
export function useBarLayout({
  menuBarShown,
  titleRowShown,
  rail,
  railOff,
  zen,
}: {
  menuBarShown: boolean;
  titleRowShown: boolean;
  rail: boolean;
  railOff: boolean;
  zen: boolean;
}): BarLayout {
  const fullscreen = useFullscreenMark();
  const phone = usePhoneLayout();
  const layout = barLayout({
    // A web page has no traffic lights: its bar leads with the menu button.
    platform: isPlayground ? "linux" : platformName(),
    menuBar: appDrawsWindowFrame && menuBarShown,
    titleRow: titleRowShown,
    rail,
    railOff,
    zen,
    fullscreen,
    phone,
  });
  const { rows, menuInRail, sideToTop, railToTop } = layout;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.barRows = String(rows);
    root.toggleAttribute("data-menu-in-rail", menuInRail);
    root.toggleAttribute("data-side-to-top", sideToTop);
    root.toggleAttribute("data-rail-to-top", railToTop);
    publishSideToTop(sideToTop);
    return () => {
      delete root.dataset.barRows;
      for (const name of [
        "data-menu-in-rail",
        "data-side-to-top",
        "data-rail-to-top",
      ])
        root.removeAttribute(name);
    };
  }, [rows, menuInRail, sideToTop, railToTop]);
  return layout;
}
