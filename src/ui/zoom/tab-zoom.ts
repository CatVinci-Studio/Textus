import { tabElement } from "../layout/tab-element";
import { createSubscribers } from "../../platform/utils/store";
import { forgetWithTab } from "../../platform/utils/tab-scope";

/**
 * The documents' zoom, its one owner: the window's, which a tab takes
 * unless it has its own (zoom not together). Painted as `--content-zoom` -
 * the window's on the page's body (off the root, whose changes mean a new
 * look), a tab's on its view - for the styles;
 * read here, never from the page.
 */
let windowZoom = 1;
const zooms = new Map<string, number>();
const subscribers = createSubscribers();

/** What derives the page's layout from a zoom (the column's type, the
 *  margin's room): run inside the zoom, before the scroll owners read the
 *  page again (engine/scroll/scroll-owner.ts). Never a scroll. */
const layouts = createSubscribers();

/** Inside `zoomChange`: readers are told once it is done. */
let changing = 0;
let owed = false;

const publish = () => {
  subscribers.publish();
};

const told = () => {
  layouts.publish();
  if (changing) owed = true;
  else publish();
};

/** Runs `change` (zoom set, the page held by it) and tells those who read
 *  the zoom only after: none of them sees the page half laid out. */
export function zoomChange(change: () => void): void {
  const release = quietZoom();
  try {
    change();
  } finally {
    release();
  }
}

/** Readers told nothing until the returned release: a pinch laid out live
 *  frame by frame is heard once, as it lands. What lays the page out by
 *  the zoom still runs at each change. */
export function quietZoom(): () => void {
  changing++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--changing === 0 && owed) {
      owed = false;
      publish();
    }
  };
}

/** How far a document zooms out and in. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;

/** Calls `changed` after any zoom changes; returns the stop. */
export const onZoom = subscribers.subscribe;

/** The zoom has come to rest (useZoom: a pinch landed, a run of steps
 *  stopped): what keeps it (the window's session) writes it now, never a
 *  zoom half way through a gesture. */
const landings = createSubscribers();
let landed = 0;
export function zoomLanded(): void {
  landed++;
  landings.publish();
}
export const onZoomLanded = landings.subscribe;
/** Changes once per landing: a store's snapshot of it. */
export const landedVersion = () => landed;

/** A pinch begins: the page is about to be drawn scaled under whatever
 *  floats over it at a fixed place (a menu, a card), which closes. */
const pinches = createSubscribers();
export const pinchBegins = pinches.publish;
export const onPinchBegins = pinches.subscribe;

/** A zoom asked for from the page (the corner's readout): heard by the one
 *  that zooms (useZoom), so it lands as a menu's does. */
type ZoomAsk = (id: string, zoom: number) => void;
let asked: ZoomAsk | null = null;
export function hearZoomAsked(ask: ZoomAsk): () => void {
  asked = ask;
  return () => {
    if (asked === ask) asked = null;
  };
}
export const askZoom: ZoomAsk = (id, zoom) => asked?.(id, zoom);

/** The zoom new tabs start at, and every tab without its own. */
export function setWindowZoom(zoom: number): void {
  windowZoom = zoom;
  document.body.style.setProperty("--content-zoom", String(zoom));
  told();
}

/** The zoom tab `id` is drawn at; the window's for none. */
export function zoomOf(id: string | null | undefined): number {
  return (id && zooms.get(id)) || windowZoom;
}

export function setTabZoom(id: string, zoom: number): void {
  if (!forgetWithTab(id, "zoom", () => zooms.delete(id))) return;
  zooms.set(id, zoom);
  tabElement(id)?.style.setProperty("--content-zoom", String(zoom));
  told();
}

/** Every tab back to the window's zoom. */
export function clearTabZooms(): void {
  for (const id of zooms.keys())
    tabElement(id)?.style.removeProperty("--content-zoom");
  zooms.clear();
  told();
}

/** The tabs `ids` that follow the window keep the zoom it has now, before
 *  the window's changes: a new default is for tabs to come. */
export function keepWindowZoomIn(ids: readonly string[]): void {
  for (const id of ids) if (!zooms.has(id)) setTabZoom(id, windowZoom);
}

/** The tabs' own zooms by their files' paths (`pathOf`), for the window's
 *  session: a tab with no file of its own isn't kept. */
export function zoomsByPath(
  pathOf: (id: string) => string | null,
): Record<string, number> {
  const byPath: Record<string, number> = {};
  for (const [id, zoom] of zooms) {
    const path = pathOf(id);
    if (path) byPath[path] = zoom;
  }
  return byPath;
}

/** The zooms a session kept (`zoomsByPath`, read from disk, so untrusted)
 *  given back to the tabs now showing those files (`idOf`, path to id). */
export function restoreZooms(
  saved: unknown,
  idOf: ReadonlyMap<string, string>,
): void {
  if (!saved || typeof saved !== "object") return;
  for (const [path, zoom] of Object.entries(saved)) {
    const id = idOf.get(path);
    if (id && typeof zoom === "number" && zoom >= MIN_ZOOM && zoom <= MAX_ZOOM)
      setTabZoom(id, zoom);
  }
}

/** The style a tab's view is drawn with for its zoom. */
export function tabZoomStyle(id: string): Record<string, string> | undefined {
  const zoom = zooms.get(id);
  return zoom === undefined ? undefined : { "--content-zoom": String(zoom) };
}

/** The zoom `at` is drawn at: its tab's, else the window's. */
export function contentZoom(at?: Element): number {
  return zoomOf(at?.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId);
}

/** Calls `changed` with `at`'s zoom whenever it changes, inside the zoom:
 *  for what lays the page out by it, before anything reads the page. */
export function onZoomLayout(
  changed: (zoom: number) => void,
  at: Element,
): () => void {
  let last = contentZoom(at);
  const layout = () => {
    const now = contentZoom(at);
    if (now === last) return;
    last = now;
    changed(now);
  };
  return layouts.subscribe(layout);
}

/** Calls `changed` with `at`'s zoom whenever it changes, once the zoom is
 *  laid out: for what only reads it. Returns the stop. */
export function watchContentZoom(
  changed: (zoom: number) => void,
  at?: Element,
): () => void {
  let last = contentZoom(at);
  return onZoom(() => {
    const now = contentZoom(at);
    if (now === last) return;
    last = now;
    changed(now);
  });
}
