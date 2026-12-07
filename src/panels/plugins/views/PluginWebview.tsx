import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { FrameLink, sandboxedFrame, webviewDocument } from "../host/frames";
import { webviewMessage } from "../manager";
import { pluginName, pluginRecord } from "../store/plugin-records";
import { grantedHosts } from "../store/permissions";
import { windowInfo } from "../store/plugin-records";
import { useSettingsIfAny } from "../../../platform/prefs/SettingsContext";
import {
  documentWidth,
  FrameView,
  pageView,
  zoomMode as zoomModeOf,
  type PageSpec,
} from "./page-view";
import type { PageZoom } from "../store/manifest-types";
import { closePage, hearing } from "./page-close";
import { pageMenuEntries } from "./webview-menu";
import { openPageLink } from "./page-links";
import {
  clipboardText,
  textFieldItems,
} from "../../../ui/controls/text-field-menu";
import { inWindow, passInput, type PageInput } from "./frame-input";
import { createPortal } from "react-dom";
import { layerRoot } from "../../../ui/tokens/layers";
import { logPluginMessage } from "../store/plugin-log";
import {
  ContextMenu,
  type ContextMenuEntry,
} from "../../../ui/controls/ContextMenu";
import { Presence } from "../../../ui/motion/usePresence";
import { contentZoom } from "../../../ui/zoom/tab-zoom";
import {
  frameRoom,
  rememberFrameRoom,
  roomAt,
  roomStyle,
} from "./frame-heights";
import {
  setWebviewState,
  subscribeWebviews,
  webview,
  webviewConnected,
  webviewState,
  webviewHtml,
  type WebviewRecord,
} from "./webviews";
import { CLIPBOARD_PICK_MS } from "../../../platform/utils/timing";

/** A webview's whole page, drawn as `spec` says where `at` is, its
 *  frame's title, and what the page is given in it. */
export function webviewPage(
  record: WebviewRecord,
  html: string,
  spec: PageSpec = { kind: record.kind },
  at?: Element,
) {
  const plugin = pluginRecord(record.plugin);
  const view = pageView(spec, at);
  return {
    srcdoc: webviewDocument(html, {
      themeCss: view.css,
      dark: view.dark,
      zoom: zoomModeOf(spec) === "css" ? view.zoom : 1,
      sourceRoom: view.sourceRoom,
      maxHeight: view.maxHeight,
      frameHosts: grantedHosts(plugin?.granted ?? []),
      language: windowInfo().language(),
      l10n: plugin?.manifest?.l10n ?? {},
      floating: record.kind === "floating",
      sidebar: record.kind === "sidebar",
    }),
    title: plugin ? pluginName(plugin) : record.plugin,
    view,
  };
}

/** The text items a page may put in its menu (api.textItems), its own
 *  prefix before them ("text:cut"). */
const CLIPBOARD_ITEMS = ["cut", "copy", "paste"];

/** A page's own zoom, kept current, and the way to tell the page when it
 *  changes (set while it is shown). */
function useZoomTeller(zoom: number) {
  const ownZoom = useRef(zoom);
  ownZoom.current = zoom;
  const tellZoom = useRef<(() => void) | null>(null);
  useEffect(() => tellZoom.current?.(), [zoom]);
  return { ownZoom, tellZoom };
}

/**
 * Where a plugin's webview is drawn: a sandboxed frame rebuilt on new HTML,
 * kept in the window's theme, its messages passed both ways.
 */
export function PluginWebview({
  id,
  className,
  fitHeight,
  fitWidth,
  zoom = 1,
  interfaceSize = false,
  zoomMode,
  heightKey,
}: {
  id: string;
  /** What the page's height is remembered by, a frame made again for it
   *  starting there. */
  heightKey?: string;
  className?: string;
  /** A block in the document drawn at the interface's text size, not
   *  the document's; it zooms with the document all the same. */
  interfaceSize?: boolean;
  /** The frame as tall as its page, up to this many pixels (asked as it
   *  changes, when a function). */
  fitHeight?: number | (() => number);
  /** Told the width the page's content asks for (`setContentWidth`), in
   *  the px of the document round the frame; null when it asks for none. */
  fitWidth?: (width: number | null) => void;
  /** A page in the document: its own size, times the document's zoom. */
  zoom?: number;
  /** How the page takes the document's zoom (page-view.ts). */
  zoomMode?: PageZoom;
}) {
  const html = useSyncExternalStore(subscribeWebviews, () => webviewHtml(id));
  // The page is made again in a new language, its strings and `lang` too.
  const language = useSettingsIfAny()?.settings.language;
  const boxRef = useRef<HTMLDivElement>(null);
  const closeMenuRef = useRef<(() => void) | null>(null);
  // A menu the page asked for, drawn by the app over the page.
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuEntry[];
    close: () => void;
  } | null>(null);

  // The size the page draws at: its own times the document's.
  const { ownZoom, tellZoom } = useZoomTeller(zoom);
  // The latest, so a new one doesn't make the page again.
  const widthTold = useRef(fitWidth);
  widthTold.current = fitWidth;
  // The frame shown, closed in order (page-close.ts) when it is replaced
  // or, before React takes the box out of the page, when this unmounts.
  const closeFrame = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => closeFrame.current?.(), []);
  useEffect(() => {
    const box = boxRef.current;
    const current = webview(id);
    if (!box || html === null || !current) return;
    // A code block's page is drawn in the document, at its text size and
    // zoom (unless it asks for the interface's); a settings page is only as
    // tall as its page, still interface (page-view.ts).
    const heightLimit = () =>
      typeof fitHeight === "function" ? fitHeight() : (fitHeight ?? 0);
    const spec = (): PageSpec => ({
      kind: current.kind,
      interfaceSize,
      fenceZoom: ownZoom.current,
      zoom: zoomMode,
      maxHeight: fitHeight === undefined ? undefined : heightLimit,
    });
    const page = webviewPage(current, html, spec(), box);
    // What the plugin has yet to hear of what the page said.
    const heard = new Set<Promise<unknown>>();
    const frame = sandboxedFrame(page.srcdoc, page.title, { fullscreen: true });
    const view = new FrameView(frame, spec, page.view);
    frame.className = "plugin-webview-frame";
    let endpoint: Parameters<typeof webviewConnected>[1] = null;
    // The clipboard is the page's only through a menu the window drew: a
    // Cut, Copy or Paste the user just picked there (the window's text menu,
    // or the text items a page put in its own menu), once.
    let picked: { action: unknown; until: number } | null = null;
    const pickedNow = (...actions: string[]) => {
      const ok =
        !!picked &&
        actions.includes(String(picked.action)) &&
        Date.now() < picked.until;
      picked = null;
      return ok;
    };
    // A menu the page asks for, at its point in the page: the value picked.
    const askMenu = (items: unknown, x: unknown, y: unknown, clip = false) =>
      new Promise<unknown>((resolve) => {
        let done = false;
        const finish = (value: unknown) => {
          if (done) return;
          done = true;
          const action = String(value ?? "").replace(/^.*:/, "");
          picked =
            clip || CLIPBOARD_ITEMS.includes(action)
              ? { action, until: Date.now() + CLIPBOARD_PICK_MS }
              : null;
          setMenu(null);
          resolve(value);
        };
        const at = inWindow(frame, { x, y });
        closeMenuRef.current = () => finish(null);
        setMenu({
          x: at.clientX,
          y: at.clientY,
          items: pageMenuEntries(items, finish),
          close: () => finish(null),
        });
      });
    const link = new FrameLink(
      frame,
      {
        message: ({ message }: { message: unknown }) =>
          hearing(heard, () => webviewMessage(id, message)),
        state: ({ state }: { state: unknown }) =>
          setWebviewState(current.key, state),
        menu: ({ items, x, y }: { items: unknown; x: unknown; y: unknown }) =>
          askMenu(items, x, y),
        // A text field's menu in the page, the window's own (text-field-menu.tsx).
        textMenu: ({
          x,
          y,
          selected,
        }: {
          x: unknown;
          y: unknown;
          selected: unknown;
        }) =>
          askMenu(
            textFieldItems(windowInfo().strings(), selected === true),
            x,
            y,
            true,
          ),
        textItems: ({ selected }: { selected: unknown }) =>
          textFieldItems(windowInfo().strings(), selected === true),
        clipboardWrite: ({ text }: { text: unknown }) =>
          pickedNow("copy", "cut")
            ? navigator.clipboard.writeText(String(text ?? "")).then(() => true)
            : false,
        clipboardRead: () => (pickedNow("paste") ? clipboardText() : ""),
        input: (input: PageInput) =>
          passInput(frame, input, {
            menuClose: () => closeMenuRef.current?.(),
          }),
        // The page's errors and console, in the plugin's log in Settings.
        log: ({ level, message }: { level: unknown; message: unknown }) =>
          logPluginMessage(
            current.plugin,
            level === "error" || level === "warn" ? level : "info",
            `(page) ${String(message ?? "")}`,
          ),
        openLink: openPageLink,
        contentWidth: ({ width }: { width: unknown }) =>
          widthTold.current?.(
            typeof width === "number" && width > 0
              ? documentWidth(spec(), frame, width)
              : null,
          ),
        height: ({
          height,
          full,
          seq,
        }: {
          height: unknown;
          full?: unknown;
          seq?: unknown;
        }) => {
          if (!fitHeight || typeof height !== "number") return;
          if (heightKey === undefined) {
            const fitted = Math.min(Math.max(height, 24), heightLimit());
            frame.style.height = `${fitted}px`;
            return;
          }
          // Its height with no limit on it, where the page says (1.13):
          // the block's limit is the stylesheet's (plugin-code-blocks.css).
          const whole =
            typeof full === "number" && full > height ? full : height;
          const room = { height: Math.max(whole, 24), zoom: view.zoomAt(seq) };
          rememberFrameRoom(heightKey, room);
          for (const [name, value] of Object.entries(roomStyle(room)))
            box.style.setProperty(name, value);
        },
      },
      () => ({
        state: webviewState(current.key) ?? null,
        language: windowInfo().language(),
        view: view.connecting(),
        zoomMode: zoomModeOf(spec()),
      }),
      (connected) => {
        endpoint = connected;
        webviewConnected(id, connected);
        view.connected(connected);
      },
    );
    tellZoom.current = view.request;
    // Out of sight (its tab behind another, its panel closed) the page is
    // told, to keep what it would lose if let go.
    const sight = new IntersectionObserver(([entry]) =>
      endpoint?.notify("visible", { visible: entry.isIntersecting }),
    );
    sight.observe(box);
    // The page is made at the document's zoom of now: its room, kept
    // from an earlier one, is put in it.
    const kept = heightKey === undefined ? undefined : frameRoom(heightKey);
    if (kept)
      for (const [name, value] of Object.entries(
        roomStyle(roomAt(kept, contentZoom(box))),
      ))
        box.style.setProperty(name, value);
    box.replaceChildren(frame);
    const close = () => {
      closeFrame.current = null;
      sight.disconnect();
      view.stop();
      tellZoom.current = null;
      closePage(id, frame, link, heard);
    };
    closeFrame.current = close;
    return () => {
      if (closeFrame.current === close) close();
    };
  }, [
    id,
    html,
    fitHeight,
    ownZoom,
    tellZoom,
    interfaceSize,
    zoomMode,
    language,
    heightKey,
  ]);

  return (
    <>
      <div
        ref={boxRef}
        className={`plugin-webview ${className ?? ""}`}
        data-webview-id={id}
        style={
          heightKey === undefined
            ? undefined
            : (roomStyle(frameRoom(heightKey)) as CSSProperties)
        }
      />
      {/* On the body: a page in a document sits inside its zoom, which
          would scale the menu's window coordinates a second time. */}
      {createPortal(
        <Presence show={menu !== null}>
          {menu && (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              items={menu.items}
              onClose={menu.close}
            />
          )}
        </Presence>,
        layerRoot("menu"),
      )}
    </>
  );
}
