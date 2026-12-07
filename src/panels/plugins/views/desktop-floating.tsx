import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { windowIpc } from "../../../platform/ipc";
import { useChromeScale } from "../../../ui/controls/useChromeScale";
import {
  emitToWindow,
  listenToThisWindow,
  unlistenAll,
} from "../../../platform/events";
import { webviewMessage } from "../manager";
import { watchTheme } from "./theme-vars";
import { pageView, viewMessage } from "./page-view";
import { windowInfo } from "../store/plugin-records";
import { webviewPage } from "./PluginWebview";
import { useResolvedWebview } from "./plugin-webview-hosts";
import {
  setWebviewState,
  subscribeWebviews,
  webview,
  webviewConnected,
  webviewState,
  webviewHtml,
} from "./webviews";
import {
  closeFloating,
  floatingMenuItems,
  floatingBase,
  floatingSize,
  moveFloating,
  touchFloating,
  type FloatingView,
} from "./floating-views";

/** The folded dot's size, on the desktop as in the window. */
export const DOT_SIZE = 40;

/** What the floating window tells the editor window that runs its plugin. */
export type FloatingUp =
  /** The window is up and asks for the page; again after a reload. */
  | { view: string; kind: "hello" }
  /** The page's frame is up: its messages can flow. */
  | { view: string; kind: "ready" }
  | { view: string; kind: "message"; message: unknown }
  | { view: string; kind: "state"; state: unknown }
  | { view: string; kind: "moved"; x: number; y: number }
  | { view: string; kind: "resized"; scale: number; x: number; y: number }
  | { view: string; kind: "poke" }
  /** One of the plugin's own menu items, by its place in `menu`. */
  | { view: string; kind: "menuItem"; index: number }
  | { view: string; kind: "fold" | "unfold" | "close" | "toWindow" };

/** What the editor window sends down: the page, then the frame's calls. */
export type FloatingDown =
  | {
      view: string;
      kind: "page";
      srcdoc: string;
      title: string;
      /** The plugin's icon for the folded dot, or null. */
      icon: string | null;
      /** The plugin's own items for its right-click menu, by label. */
      menu: string[];
      /** The manifest's size and the user's scale of it, to resize by. */
      size: { width: number; height: number; scale: number };
      init: Record<string, unknown>;
      folded: boolean;
    }
  | { view: string; kind: "notify"; method: string; params: unknown }
  | { view: string; kind: "folded"; folded: boolean };

export const FLOATING_UP = "floating-up";
export const FLOATING_DOWN = "floating-down";

/**
 * A floating view on the desktop, seen from the editor window that runs
 * its plugin: the window opened where it was left, the plugin's page sent
 * to it, and its frame's messages passed both ways as if it were here.
 */
export function DesktopFloating({ view }: { view: FloatingView }) {
  const { record } = useResolvedWebview(
    view.plugin,
    "floating",
    `${view.plugin}:${view.view}`,
    { view: view.view },
  );
  const id = record?.id ?? null;
  const html = useSyncExternalStore(subscribeWebviews, () => webviewHtml(id));
  const label = useFloatingWindow(view);
  const chrome = useChromeScale();
  // The view as it is when the page goes: the folded state is sent on its
  // own, the page once per HTML (and again when the window asks).
  const pageAround = useEffectEvent(
    (
      { srcdoc, title }: ReturnType<typeof webviewPage>,
      key: string,
    ): FloatingDown => ({
      view: view.view,
      kind: "page",
      srcdoc,
      title,
      icon: view.icon,
      menu: floatingMenuItems(view).map((item) => item.label),
      size: floatingBase(view, chrome),
      init: {
        state: webviewState(key) ?? null,
        language: windowInfo().language(),
      },
      folded: view.folded,
    }),
  );

  useEffect(() => {
    if (!label || !id || html === null) return;
    const current = webview(id);
    if (!current) return;
    const down = (payload: FloatingDown) =>
      void emitToWindow(label, FLOATING_DOWN, payload);
    const page = webviewPage(current, html);
    // What the page has: its srcdoc's again whenever it is sent.
    let had = page.view;
    let seq = 0;
    const sendPage = () => {
      had = page.view;
      down(pageAround(page, current.key));
    };
    sendPage();
    const endpoint = {
      notify: (method: string, params?: unknown) =>
        down({ view: view.view, kind: "notify", method, params }),
      call: () => Promise.reject(new Error("A floating view takes no calls.")),
      close: () => {},
    };
    const stop = unlistenAll(
      listenToThisWindow<FloatingUp>(FLOATING_UP, ({ payload }) => {
        if (payload.view !== view.view) return;
        if (payload.kind === "hello") sendPage();
        else if (payload.kind === "ready") webviewConnected(id, endpoint);
        else if (payload.kind === "message")
          webviewMessage(id, payload.message);
        else if (payload.kind === "state")
          setWebviewState(current.key, payload.state);
      }),
    );
    const stopTheme = watchTheme(() => {
      const now = pageView({ kind: current.kind }, undefined);
      const message = viewMessage(had, now, seq + 1);
      if (!message) return;
      seq++;
      had = now;
      endpoint.notify("view", message);
    });
    return () => {
      stop();
      stopTheme();
      webviewConnected(id, null);
    };
  }, [label, id, html, view.view]);

  return null;
}

/** Opens the view's window where it was left, follows what the user does
 *  to it there, and closes it when the view closes. Answers its label. */
function useFloatingWindow(view: FloatingView): string | null {
  const label = useWindowLabel(view);
  const chrome = useChromeScale();
  const [width, height] = view.folded
    ? [DOT_SIZE * chrome, DOT_SIZE * chrome]
    : floatingSize(view, chrome);
  useEffect(() => {
    if (!label) return;
    void windowIpc
      .resizeFloatingWindow(view.view, width, height)
      .catch(() => undefined);
    void emitToWindow(label, FLOATING_DOWN, {
      view: view.view,
      kind: "folded",
      folded: view.folded,
    } satisfies FloatingDown);
  }, [label, view.view, view.folded, width, height]);
  useEffect(
    () =>
      unlistenAll(
        listenToThisWindow<FloatingUp>(FLOATING_UP, ({ payload }) => {
          if (payload.view !== view.view) return;
          if (payload.kind === "moved") {
            moveFloating(view.view, { x: payload.x, y: payload.y });
            touchFloating(view.view, "moved");
          } else if (payload.kind === "resized")
            moveFloating(view.view, {
              scale: payload.scale,
              x: payload.x,
              y: payload.y,
            });
          else if (payload.kind === "poke") touchFloating(view.view, "poke");
          else if (payload.kind === "menuItem")
            floatingMenuItems({ plugin: view.plugin, view: view.view })[
              payload.index
            ]?.onSelect();
          else if (payload.kind === "fold" || payload.kind === "unfold")
            moveFloating(view.view, { folded: payload.kind === "fold" });
          else if (payload.kind === "close") closeFloating(view.view);
          else if (payload.kind === "toWindow")
            moveFloating(view.view, { place: "window" });
        }),
      ),
    [view.view, view.plugin],
  );
  return label;
}

function useWindowLabel(view: FloatingView): string | null {
  const [label, setLabel] = useState<string | null>(null);
  const chrome = useChromeScale();
  // Opened once, where the view was left; moving it is the user's, on the
  // desktop.
  const openWindow = useEffectEvent(() => {
    const at =
      view.x === null || view.y === null ? null : { x: view.x, y: view.y };
    return windowIpc.openFloatingWindow(
      view.view,
      view.title,
      at,
      ...floatingSize(view, chrome),
    );
  });
  useEffect(() => {
    let live = true;
    openWindow()
      .then((opened) => live && setLabel(opened))
      .catch(() => live && moveFloating(view.view, { place: "window" }));
    return () => {
      live = false;
      void windowIpc.closeFloatingWindow(view.view).catch(() => undefined);
    };
  }, [view.view]);
  return label;
}
