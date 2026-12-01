import { tabElement } from "../layout/tab-element";
import { createSubscribers } from "../../utils/store";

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
/** Counts the changes, for a React store that watches them. */
let version = 0;

const told = () => {
  version++;
  subscribers.publish();
};

/** How far a document zooms out and in. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;

/** Changes once per zoom change: a store's snapshot of it. */
export const zoomVersion = () => version;

/** Calls `changed` after any zoom changes; returns the stop. */
export const onZoom = subscribers.subscribe;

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

/** A closed tab's zoom let go. */
export function forgetTabZoom(id: string): void {
  zooms.delete(id);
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

/** Calls `changed` with `at`'s zoom whenever it changes; returns the stop. */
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
