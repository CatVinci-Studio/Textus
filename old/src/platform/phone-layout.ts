import { isMobileApp, isPlayground } from "./capabilities";
import { createSubscribers } from "../utils/store";
import {
  UI_LARGE,
  UI_SIZE_NAMES,
  UI_TEXT_SCALES,
} from "../prefs/settings-values";

/**
 * The window's layout class, one answer kept current for everything that
 * asks: "phone" (one island, the rail and sidebar pushed in from the left),
 * "tablet" (the desktop's layout, its menu and frame drawn by the app) or
 * "desktop". Never "phone" on a desktop: a narrow desktop window is still a
 * desktop.
 */
export type LayoutClass = "phone" | "tablet" | "desktop";

/** The width, in the interface's own units, under which a phone or tablet
 *  app takes the phone's layout. */
const PHONE_WIDTH = 760;

/** A screen whose short side is under this is a phone's, turned either way
 *  (a phone on its side is wider than PHONE_WIDTH). The screen's, not the
 *  window's: the keyboard shortens the web view. */
const PHONE_SHORT_SIDE = 600;

/** How many px one of the interface's units takes: at the two steps past
 *  Large an upright iPad is a phone's width in its units (its sidebar left
 *  the document a strip); smaller steps keep the width. */
function unit(): number {
  const step = document.documentElement.dataset.uiSize ?? "";
  const scale = UI_TEXT_SCALES[UI_SIZE_NAMES.indexOf(step)] ?? 1;
  return scale > UI_LARGE ? scale : 1;
}

/** The layout follows the width, the phone's when narrow: the apps on a
 *  phone or tablet, and the playground, which a page may show at a phone's width. */
export const layoutFollowsWidth = () => isMobileApp || isPlayground;

function measure(): LayoutClass {
  if (!layoutFollowsWidth()) return "desktop";
  const { width, height } = screen;
  const short = Math.min(width, height);
  const phone =
    (short > 0 && short < PHONE_SHORT_SIDE) ||
    window.innerWidth <= PHONE_WIDTH * unit();
  // The playground is the desktop app however wide: no tablet's own frame.
  return phone ? "phone" : isMobileApp ? "tablet" : "desktop";
}

let current: LayoutClass | null = null;
const changes = createSubscribers();
let stopWatching = () => {};

/** Measured again on what can change it: a resize (rotation, split screen,
 *  a foldable opened) or an Interface Size step. */
function watch(): void {
  if (!layoutFollowsWidth()) return;
  const check = () => {
    const now = measure();
    if (now === current) return;
    current = now;
    changes.publish();
  };
  window.addEventListener("resize", check);
  const step = new MutationObserver(check);
  step.observe(document.documentElement, { attributeFilter: ["data-ui-size"] });
  stopWatching = () => {
    window.removeEventListener("resize", check);
    step.disconnect();
  };
}

export function layoutClass(): LayoutClass {
  if (current === null) {
    current = measure();
    watch();
  }
  return current;
}

/** Whether the phone's layout is in use now. */
export function isPhoneLayout(): boolean {
  return layoutClass() === "phone";
}

/** Calls `changed` as the layout class changes; returns the stop. */
export function onLayoutClass(changed: () => void): () => void {
  layoutClass();
  return changes.subscribe(changed);
}

/** For tests: forget the answer and stop watching. */
export function resetLayoutClass(): void {
  stopWatching();
  stopWatching = () => {};
  current = null;
}
