import { tabElement } from "../engine/layout/tab-element";
import { tabInUse } from "../engine/layout/store";
import type { ScrollPlace } from "../document/last-places";
import { ownerOf } from "../engine/scroll/scroll-owner";
import { placeOf } from "./reading-place";
/**
 * Back and Forward: the places a jump left - a followed link, an outline
 * heading, another tab - as a tab and its reading place (a block and how
 * far into it: good at any width or zoom, where a scroll offset isn't).
 */

export interface NavPlace {
  tabId: string;
  place: ScrollPlace;
}

const MAX = 50;
/** Within this many pixels of one block, two places are one. */
const NEAR = 40;

export class NavHistory {
  private back: NavPlace[] = [];
  private forward: NavPlace[] = [];

  /** A jump is leaving `place`: Back returns to it, Forward is forgotten. */
  leave(place: NavPlace): void {
    const last = this.back.at(-1);
    if (
      last?.tabId === place.tabId &&
      last.place.block === place.place.block &&
      Math.abs(last.place.into - place.place.into) < NEAR
    )
      return;
    this.back.push(place);
    if (this.back.length > MAX) this.back.shift();
    this.forward = [];
  }

  /** The place one step back (-1) or forward (1) from `here`, skipping
   *  tabs since closed; null at the end. */
  step(
    direction: -1 | 1,
    here: NavPlace | null,
    alive: (tabId: string) => boolean,
  ): NavPlace | null {
    const [from, to] =
      direction < 0 ? [this.back, this.forward] : [this.forward, this.back];
    for (let place = from.pop(); place; place = from.pop()) {
      if (!alive(place.tabId)) continue;
      if (here) to.push(here);
      return place;
    }
    return null;
  }
}

export const navHistory = new NavHistory();

function scrollerIn(tab: Element | null): HTMLElement | null {
  return tab?.querySelector<HTMLElement>(".editor-scroll") ?? null;
}

export function tabScroller(tabId: string): HTMLElement | null {
  return scrollerIn(tabElement(tabId));
}

/** Where tab `tabId` is read now; null for none shown. */
export function tabPlace(tabId: string | null): NavPlace | null {
  const scroller = tabId ? tabScroller(tabId) : null;
  const place = placeOf(ownerOf(scroller)?.anchor() ?? null);
  return tabId && place ? { tabId, place } : null;
}

/** Where the front tab is now. */
export const frontPlace = (): NavPlace | null => tabPlace(tabInUse());

/** Called before a jump within the front document. */
export function noteJump(): void {
  const here = frontPlace();
  if (here) navHistory.leave(here);
}

/** Where a tab Back or Forward brings to the front is to be read, until
 *  its pane goes there as it is shown (EditorPane.tsx) - in place of
 *  where it was left. */
const arrivals = new Map<string, ScrollPlace>();

export function arriveAt(tabId: string, place: ScrollPlace): void {
  arrivals.set(tabId, place);
}

/** The place `tabId` is arriving at, taken once. */
export function takeArrival(tabId: string): ScrollPlace | undefined {
  const place = arrivals.get(tabId);
  arrivals.delete(tabId);
  return place;
}
