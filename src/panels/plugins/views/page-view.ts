import {
  contentZoom,
  onZoomLayout,
  watchContentZoom,
} from "../../../editor/api";
import { windowIsDark } from "../../../ui/tokens/appearance";
import { scaledPx } from "../../../ui/tokens/chrome-scale";
import type { Endpoint } from "../host/rpc";
import { watchTheme, webviewThemeCss } from "./theme-vars";
import type { WebviewKind } from "./webviews";
import type { PageZoom } from "../store/manifest-types";

/**
 * How a plugin's page is drawn - its theme, its zoom, its text's scale -
 * decided in one place for its first page, every change and every
 * reconnect, and sent to it as one `view` message holding only what
 * changed (webview-api.js applies it).
 */

/** Where a page is and what it asked for. */
export interface PageSpec {
  kind: WebviewKind;
  /** A block in the document drawn at the interface's size. */
  interfaceSize?: boolean;
  /** The block's own size (its fence's `zoom=`). */
  fenceZoom?: number;
  /** How it takes the zoom (the manifest's `zoom`): its root's CSS zoom
   *  ("css", a block's default), its text's scale ("scale"), told and
   *  left to it ("page", a tab that asked to zoom), or not at all
   *  ("fixed": a block at the interface's size, its fence's own size on
   *  its root as "css" would). */
  zoom?: PageZoom;
  /** The most the frame is drawn tall, in the window's px (a block's
   *  share of the window): told to the page, which scrolls inside past it. */
  maxHeight?: () => number;
}

interface PageLook {
  css: string;
  dark: boolean;
}

export interface PageView extends PageLook {
  /** The zoom the page draws itself at. */
  zoom: number;
  /** Its text's scale: the interface's, or the document's for a page
   *  that reads as the document. */
  scale: number;
  /** Screen pixels per page pixel: what a canvas is backed at. */
  ratio: number;
  /** The room a block leaves its source button, in page px (0: none). */
  sourceRoom: number;
  /** The most its frame is drawn tall, in page px (0: no limit). */
  maxHeight: number;
}

/** What a page is sent: `css` and `dark` only when they changed. */
export type ViewMessage = { seq: number } & Omit<PageView, keyof PageLook> &
  Partial<PageLook>;

/** Whether a page reads as the document does: its text at the body's. */
function inDocument(spec: PageSpec): boolean {
  return (
    spec.kind === "codeBlock" && !spec.interfaceSize && spec.zoom !== "fixed"
  );
}

/** Whether a page follows the document's zoom. */
function followsZoom(spec: PageSpec): boolean {
  return (
    spec.zoom !== "fixed" && (spec.kind === "codeBlock" || spec.zoom === "page")
  );
}

/** The document's zoom as the page at `at` is laid out in it: 1 for one
 *  out of it. A height it measures is relative to this. */
export function documentZoom(spec: PageSpec, at: Element | undefined): number {
  return followsZoom(spec) ? contentZoom(at) || 1 : 1;
}

/** The size the page draws at: the document's zoom times its fence's. */
function ownZoom(spec: PageSpec, at: Element | undefined): number {
  return spec.kind === "codeBlock" || spec.zoom === "page"
    ? documentZoom(spec, at) * (spec.fenceZoom ?? 1)
    : 1;
}

/** How `spec`'s page takes the zoom. */
export function zoomMode(spec: PageSpec): PageZoom {
  return spec.zoom ?? (spec.kind === "codeBlock" ? "css" : "page");
}

/** Whether the page's zoom is its root's CSS zoom. */
export const zoomsRoot = (mode: PageZoom) => mode === "css" || mode === "fixed";

/** What a block's source button takes at its page's end, in interface
 *  px: the button is drawn at the interface's size, out of the document's zoom
 *  (plugin-code-blocks.css), so the page's px for it shrink as it zooms. */
const SOURCE_ROOM_PX = 44;

/** The look of each kind, read once for every frame changing together. */
let looks: Map<boolean, PageLook> | null = null;

function pageLook(spec: PageSpec): PageLook {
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

const TEXT_SCALE = /--ui-text-scale:\s*([\d.]+);/g;

/** The text scale `css` gives: its last, which is the one that holds. */
function textScale(css: string): number {
  const all = [...css.matchAll(TEXT_SCALE)];
  return Number(all[all.length - 1]?.[1] ?? 1);
}

/** The page's whole view, `at` being where it is shown. */
export function pageView(spec: PageSpec, at: Element | undefined): PageView {
  const look = pageLook(spec);
  const zoom = ownZoom(spec, at);
  const base = textScale(look.css);
  const mode = zoomMode(spec);
  // Only "css" and "fixed" zoom the page's root; else its px are the
  // screen's.
  const root = zoomsRoot(mode) ? zoom : 1;
  const scale = mode === "scale" ? base * zoom : base;
  const css = mode === "scale" ? withTextScale(look.css, scale) : look.css;
  return {
    css,
    dark: look.dark,
    zoom,
    scale,
    ratio: window.devicePixelRatio * root,
    sourceRoom: spec.kind === "codeBlock" ? scaledPx(SOURCE_ROOM_PX) / root : 0,
    maxHeight: spec.maxHeight ? spec.maxHeight() / root : 0,
  };
}

/** The width a page asked for its content (`setContentWidth`, in its own
 *  px) in the px of the document round its frame: as wide as its root's
 *  zoom draws it on screen, out of the document's zoom. */
export function documentWidth(
  spec: PageSpec,
  at: Element | undefined,
  width: number,
): number {
  const root = zoomsRoot(zoomMode(spec)) ? ownZoom(spec, at) : 1;
  return (width * root) / documentZoom(spec, at);
}

/** `then` on each resize of the window: a frame's height limit is its
 *  share of the window's. */
function onWindowResize(then: () => void): () => void {
  window.addEventListener("resize", then);
  return () => window.removeEventListener("resize", then);
}

/** `css` with its text scale `scale`, last so it holds: every length
 *  of a plugin's page grows by it (scale-lengths.ts). */
function withTextScale(css: string, scale: number): string {
  return css.replace(/\n\}$/, `\n  --ui-text-scale: ${scale.toFixed(3)};\n}`);
}

/** What a page that has `had` is sent to have `now`; null when nothing
 *  changed - a theme's text redrawn by every chart, a zoom laid out. */
export function viewMessage(
  had: PageView | null,
  now: PageView,
  seq: number,
): ViewMessage | null {
  const look = !had || had.css !== now.css || had.dark !== now.dark;
  if (
    !look &&
    had.zoom === now.zoom &&
    had.scale === now.scale &&
    had.ratio === now.ratio &&
    had.sourceRoom === now.sourceRoom &&
    had.maxHeight === now.maxHeight
  )
    return null;
  const { css, dark, ...rest } = now;
  return { seq, ...rest, ...(look ? { css, dark } : {}) };
}

/**
 * A frame's view, kept current: every change in one window task sent as
 * one message, a zoom's in the task that zooms the column (onZoomLayout),
 * before it is painted. A block held through a live pinch is told only
 * where the pinch lands.
 */
export class FrameView {
  /** What the page has; its srcdoc's until it is connected. */
  private had: PageView;
  private seq = 0;
  private endpoint: Endpoint | null = null;
  private queued = false;
  /** The document's zoom each recent view was sent at, by its seq: what
   *  a height the page measured in it is relative to. */
  private readonly zooms = new Map<number, number>();
  private readonly stops: (() => void)[];

  constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly spec: () => PageSpec,
    first: PageView,
  ) {
    this.had = first;
    this.zooms.set(0, documentZoom(spec(), frame));
    const zooms = followsZoom(spec());
    this.stops = [
      watchTheme(this.request),
      zooms ? onZoomLayout(this.request, frame) : () => {},
      zooms ? watchContentZoom(this.request, frame) : () => {},
      spec().maxHeight ? onWindowResize(this.request) : () => {},
    ];
  }

  /** The whole view for a page just loaded, which it applies before it is
   *  connected (`init`). */
  connecting(): ViewMessage {
    const now = pageView(this.spec(), this.frame);
    this.had = now;
    this.sent(++this.seq);
    return viewMessage(null, now, this.seq)!;
  }

  /** The document's zoom view `seq` was sent at: the current one for a
   *  view no longer known. */
  zoomAt(seq: unknown): number {
    return (
      (typeof seq === "number" && this.zooms.get(seq)) ||
      documentZoom(this.spec(), this.frame)
    );
  }

  private sent(seq: number): void {
    this.zooms.set(seq, documentZoom(this.spec(), this.frame));
    for (const old of this.zooms.keys())
      if (old < seq - 8) this.zooms.delete(old);
  }

  connected(endpoint: Endpoint | null): void {
    this.endpoint = endpoint;
  }

  /** Asks for the view to be sent, once for every change in this task. */
  readonly request = () => {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(this.flush);
  };

  private readonly flush = () => {
    this.queued = false;
    if (!this.endpoint) return;
    const view = pageView(this.spec(), this.frame);
    const message = viewMessage(this.had, view, this.seq + 1);
    if (!message) return;
    this.sent(++this.seq);
    this.had = view;
    this.endpoint.notify("view", message);
  };

  stop(): void {
    for (const stop of this.stops) stop();
    this.endpoint = null;
  }
}
