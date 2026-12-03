import { contentZoom } from "../../engine/zoom/tab-zoom";
import { windowIsDark } from "../../engine/tokens/appearance";
import { webviewThemeCss } from "./theme-vars";
import type { WebviewKind } from "./webviews";

/**
 * How a plugin's page is drawn - its theme and its zoom - decided in one
 * place for its first page, every change and every reconnect, so none of
 * them draws it another way.
 */

/** Where a page is and what it asked for. */
export interface PageSpec {
  kind: WebviewKind;
  /** A block in the document drawn at the interface's size. */
  interfaceSize?: boolean;
  /** The block's own size (its fence's `zoom=`). */
  fenceZoom?: number;
}

export interface PageLook {
  css: string;
  dark: boolean;
}

/** Whether a page reads as the document does: its text at the body's. */
function inDocument(spec: PageSpec): boolean {
  return spec.kind === "codeBlock" && !spec.interfaceSize;
}

/** The look of each kind, read once for every frame changing together. */
let looks: Map<boolean, PageLook> | null = null;

export function pageLook(spec: PageSpec): PageLook {
  if (!looks) {
    looks = new Map();
    queueMicrotask(() => (looks = null));
  }
  const key = inDocument(spec);
  let look = looks.get(key);
  if (!look) {
    look = { css: webviewThemeCss(key), dark: windowIsDark() };
    looks.set(key, look);
  }
  return look;
}

/** The zoom the page draws itself at, `at` being where it is shown. */
export function pageZoom(spec: PageSpec, at: Element | undefined): number {
  if (spec.kind !== "codeBlock") return 1;
  return (spec.interfaceSize ? 1 : contentZoom(at)) * (spec.fenceZoom ?? 1);
}

/** What a page has been given, so a frame is told only what changed:
 *  a theme's text redrawn by every chart, a zoom laid out again. */
export interface PageHas {
  look: PageLook;
  zoom: number;
}

export function lookChanged(had: PageLook, now: PageLook): boolean {
  return had.css !== now.css || had.dark !== now.dark;
}
