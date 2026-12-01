import { useEffect, useRef } from "react";
import { onFlush } from "../storage/pending-writes";
import {
  caretStaysWhereTextWas,
  pinchFromTouches,
} from "../platform/capabilities";
import {
  gesturePoint,
  listenToTouchPinch,
  watchFingers,
  type PinchAt,
} from "../engine/controls/touch-pinch";
import { textAnchor, type Anchor } from "../engine/scroll/anchor";
import {
  changeAll,
  ownerOf,
  type ScrollOwner,
} from "../engine/scroll/scroll-owner";
import { holdSource, zoomAnchor } from "./zoom-hold";
import { startLivePinch, type LivePinch } from "./live-pinch";
import { listenToThisWindow, unlistenAll } from "../platform/events";
import { allZoomPanes, zoomPanesOf } from "../engine/zoom/zoom-panes";
import { caretAgain, zoomPane, zoomTab } from "./zoom-target";
import { contentZoom, MAX_ZOOM, MIN_ZOOM } from "../engine/zoom/tab-zoom";
import {
  clearTabZooms,
  keepWindowZoomIn,
  setTabZoom,
  setWindowZoom,
  zoomChange,
} from "../engine/zoom/tab-zoom";
import { windowTabs } from "../engine/layout/store";
import {
  endPreview,
  showPreview,
  startPreview,
  type ZoomPreview,
} from "./zoom-preview";

/// Document zoom, each tab its own (or, with zoomTogether, all documents
/// one), scoped to the editor content; the window chrome stays at 100%. Published as `--content-zoom` on the tab's own
/// element (the window's default on the root, for tabs not zoomed yet).
/// Fed by trackpad pinch, mod+wheel and the View menu; a tab that shows no
/// document (Settings, an AI conversation, a plugin's page) isn't zoomed.

/// Multiplicative step for the menu/keyboard Zoom In/Out items.
const MENU_STEP = 1.1;
/// Wheel events this close together are one gesture: a scroll's own carry
/// on as a scroll, whatever key goes down meanwhile.
const SCROLL_GESTURE_MS = 250;
/// Trailing delay before persisting, so only the resting value is saved.
const PERSIST_DELAY_MS = 400;
/// A wheel pinch (no gesture end of its own) has ended after this still.
const PINCH_REST_MS = 150;

function clamp(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/// Snaps near-100% values to exactly 1, so text isn't left blurry at 98%.
function snap(zoom: number): number {
  const clamped = clamp(zoom);
  return Math.abs(clamped - 1) < 0.03 ? 1 : clamped;
}

/**
 * Applies `initialZoom` on mount and owns every zoom input for this window.
 * The live value is a ref, since pinch updates arrive per frame; `persist`
 * gets it once it comes to rest.
 */
export function useZoom(
  initialZoom: number,
  persist: (zoom: number) => void,
  /** Every document zoomed together (settings.zoomTogether). */
  together: boolean,
) {
  const zoomRef = useRef(snap(initialZoom));
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const togetherRef = useRef(together);
  togetherRef.current = together;

  // Turned on: every document takes the window's one zoom.
  useEffect(() => {
    if (!together) return;
    clearTabZooms();
  }, [together]);

  useEffect(() => {
    let raf = 0;
    let persistTimer: ReturnType<typeof setTimeout> | undefined;
    // The viewport point the next apply holds still (null: the focused
    // pane's centre).
    let anchorClientX: number | null = null;
    let anchorClientY: number | null = null;
    // The tab the next apply zooms, and to what.
    let target: HTMLElement | null = null;

    // The character a pinch's preview showed at its line, held as it lands.
    let previewText: Anchor | null = null;

    const apply = () => {
      const tab = target;
      if (!tab) return;
      zoomTo(tab);
      previewText = null;
      if (caretStaysWhereTextWas) caretAgain(tab);
    };

    const zoomTo = (tab: HTMLElement) => {
      const next = zoomRef.current;
      const prev = contentZoom(tab);
      const setZoomVar = () => {
        // Together: the window's own zoom, which every document reads.
        if (togetherRef.current) setWindowZoom(next);
        else setTabZoom(tab.dataset.tabId!, next);
      };
      if (prev === next) {
        setZoomVar();
        return;
      }
      // Zoom leaves scrollTop alone: every shown pane it reaches holds its
      // place through it, the one under the pointer the text there - one
      // change, each pane written once.
      const pane = zoomPane(tab, anchorClientX, anchorClientY);
      const reached = togetherRef.current
        ? allZoomPanes()
        : zoomPanesOf(tab.dataset.tabId!);
      const owners = reached
        .filter((p) => p.kind === "rendered")
        .map((p) => ownerOf(p.scroller))
        .filter((o): o is ScrollOwner => !!o && o.scroller.clientHeight > 0);
      const anchors = new Map<ScrollOwner, Anchor>();
      let mutate = setZoomVar;
      if (pane) {
        const box = pane.scroller.getBoundingClientRect();
        const line = Math.min(
          box.bottom,
          Math.max(box.top, anchorClientY ?? box.top + box.height / 2),
        );
        const owner = ownerOf(pane.scroller);
        if (pane.kind === "source")
          mutate = () =>
            holdSource(pane.scroller, pane.view, line, prev, next, setZoomVar);
        else if (owner) {
          const held =
            previewText ??
            zoomAnchor(
              pane.scroller,
              pane.content()!,
              anchorClientX ?? box.left + box.width / 2,
              line,
            );
          if (held) anchors.set(owner, held);
        }
      }
      zoomChange(() => changeAll(owners, "zoom", mutate, anchors));
    };

    const applyFrame = () => {
      raf = 0;
      apply();
    };

    // A pinch drawn as a preview (zoom-preview.ts) until it ends: then the
    // real zoom, at once, holding the line the preview held.
    let preview: ZoomPreview | null = null;
    let pinchRest: ReturnType<typeof setTimeout> | undefined;
    // A pinch laid out live (live-pinch.ts): the rendered pane, each frame.
    let live: LivePinch | null = null;
    let liveFrame = 0;

    // Saves a pending zoom, from the timer or when the window closes: the
    // zoom new tabs start at. Tabs on the old default keep it.
    const persistNow = () => {
      // Mid-pinch the zoom is a half-way one, drawn over the old layout:
      // set on the window, it would be laid out under the drawn scale. The
      // pinch's landing asks for the save again.
      if (persistTimer === undefined || preview || live) return;
      clearTimeout(persistTimer);
      persistTimer = undefined;
      // Each on its own: the tabs on the old default keep it. Together, the
      // window's one zoom is every tab's.
      if (!togetherRef.current)
        keepWindowZoomIn(windowTabs().map((tab) => tab.id));
      setWindowZoom(zoomRef.current);
      persistRef.current(zoomRef.current);
    };
    const unregisterFlush = onFlush(persistNow);

    // `snapped: false` mid-pinch, so the 100% snap zone doesn't feel sticky.
    // `to` the zoom from the tab's own; `tab` fixed for a pinch's gesture.
    const setZoom = (
      to: (current: number) => number,
      snapped = true,
      point: { clientX: number; clientY: number } | null = null,
      tab = zoomTab(point?.clientX ?? null, point?.clientY ?? null),
    ): boolean => {
      // A pinch still drawn lands first: any other zoom would be laid out
      // under its scale and take over the zoom it was to land at.
      landLive();
      commitPreview();
      // Not a document (the start page, Settings, a conversation): no zoom.
      if (!tab) return false;
      // Steps that come before the next frame build on each other.
      const pending = raf !== 0 && target === tab;
      target = tab;
      anchorClientX = point?.clientX ?? null;
      anchorClientY = point?.clientY ?? null;
      const zoom = to(pending ? zoomRef.current : contentZoom(tab));
      zoomRef.current = snapped ? snap(zoom) : clamp(zoom);
      if (!raf) raf = requestAnimationFrame(applyFrame);
      clearTimeout(persistTimer);
      persistTimer = setTimeout(persistNow, PERSIST_DELAY_MS);
      return true;
    };

    const commitPreview = () => {
      const shown = preview;
      if (!shown) return;
      preview = null;
      clearTimeout(pinchRest);
      const point = { clientX: shown.x, clientY: shown.line };
      // Read while still drawn scaled: what the fingers see, panned or not.
      const scroller = shown.column.closest(".editor-scroll");
      previewText = scroller
        ? textAnchor(
            shown.column,
            point.clientX,
            point.clientY,
            scroller.getBoundingClientRect().top,
          )
        : null;
      endPreview(shown);
      setZoom(() => zoomRef.current, true, point, shown.tab);
      // In this frame, or the column shows at its old size for one.
      if (raf) {
        cancelAnimationFrame(raf);
        applyFrame();
      }
    };
    const previewTo = (zoom: number) => {
      zoomRef.current = clamp(zoom);
      showPreview(preview!, zoomRef.current);
    };

    // The zoom a live pinch lays `tab` out at, frame by frame.
    const zoomOfTab = (tab: HTMLElement) => (zoom: number) =>
      togetherRef.current
        ? setWindowZoom(zoom)
        : setTabZoom(tab.dataset.tabId!, zoom);
    // Its first frame holds the page under the window's rule, with the
    // first step if one comes before it.
    const startLive = (
      tab: HTMLElement,
      base: number,
      x: number,
      y: number,
    ) => {
      live = startLivePinch(tab, base, x, y, zoomOfTab(tab));
      if (live) liveTo(base, x, y);
      return live;
    };
    // Lands a live pinch, snapped, the fingers' character held.
    const landLive = () => {
      const pinch = live;
      if (!pinch) return;
      live = null;
      cancelAnimationFrame(liveFrame);
      liveFrame = 0;
      clearTimeout(pinchRest);
      if (preview) endPreview(preview);
      preview = null;
      const zoom = (zoomRef.current = snap(zoomRef.current));
      pinch.end(() => zoomOfTab(pinch.tab)(zoom));
      if (caretStaysWhereTextWas) caretAgain(pinch.tab);
      clearTimeout(persistTimer);
      persistTimer = setTimeout(persistNow, PERSIST_DELAY_MS);
    };
    // One layout a frame, at the latest zoom asked; two frames over the
    // budget hand the rest of the pinch to the preview, from there.
    const liveTo = (zoom: number, x: number, y: number) => {
      zoomRef.current = clamp(zoom);
      if (preview) showPreview(preview, zoomRef.current);
      if (preview || liveFrame) return;
      liveFrame = requestAnimationFrame(() => {
        liveFrame = 0;
        const pinch = live;
        if (!pinch || preview || pinch.to(zoomRef.current)) return;
        // The rest drawn as a preview over the page as it is laid out now;
        // it lands as a live pinch does, by the fingers' character.
        preview = startPreview(pinch.tab, pinch.zoom, x, y);
        if (preview) showPreview(preview, zoomRef.current);
      });
    };

    // The restored zoom is the starting state, not a step to anchor.
    if (zoomRef.current !== 1) setWindowZoom(zoomRef.current);

    // A pinch: scale is cumulative from its start, so the zoom then is the
    // base it multiplies. WebKit's gesture events (a trackpad, an iPhone)
    // or, where a web view has none, two fingers' touches.
    let pinchBase = 1;
    let pinchTab: HTMLElement | null = null;
    const pinchStart = ({ clientX, clientY }: PinchAt) => {
      pinchTab = zoomTab(clientX, clientY);
      pinchBase = pinchTab ? contentZoom(pinchTab) : 1;
      landLive();
      commitPreview();
      if (pinchTab && !startLive(pinchTab, pinchBase, clientX, clientY))
        preview = startPreview(pinchTab, pinchBase, clientX, clientY);
      return pinchTab !== null;
    };
    const pinchChange = (at: PinchAt) => {
      const { scale } = at;
      if (scale > 0 && live) liveTo(pinchBase * scale, at.clientX, at.clientY);
      else if (scale > 0 && preview) previewTo(pinchBase * scale);
      else if (scale > 0 && pinchTab)
        setZoom(() => pinchBase * scale, false, at, pinchTab);
    };
    const pinchEnd = (at: PinchAt) => {
      // Landed in a frame of its own: the last step's layout is drawn.
      if (live) {
        cancelAnimationFrame(liveFrame);
        liveFrame = requestAnimationFrame(landLive);
      } else if (preview) commitPreview();
      else if (pinchTab) setZoom(() => zoomRef.current, true, at, pinchTab);
      pinchTab = null;
    };
    // iOS's gesture events carry no point: the fingers' middle, as their
    // touches say, else the middle of the pane pinched.
    const fingers = watchFingers(window);
    const middleOfPane = () => {
      const tab = pinchTab ?? zoomTab(null, null);
      const box = (
        (tab && zoomPane(tab, null, null)?.scroller) ??
        document.documentElement
      ).getBoundingClientRect();
      return {
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
      };
    };
    const gesture = (handle: (at: PinchAt) => void) => (e: Event) => {
      e.preventDefault();
      const { scale } = e as Event & PinchAt;
      const point = gesturePoint(
        e as Event & Partial<PinchAt>,
        () => fingers.middle() ?? middleOfPane(),
      );
      handle({ scale, ...point });
    };
    const onGestureStart = gesture(pinchStart);
    const onGestureChange = gesture(pinchChange);
    const onGestureEnd = gesture(pinchEnd);
    const unlistenTouchPinch = pinchFromTouches
      ? listenToTouchPinch(window, {
          start: pinchStart,
          change: pinchChange,
          end: pinchEnd,
        })
      : () => {};

    // mod+wheel zoom. Exponential, so steps are proportional to the current
    // level. Chromium reports trackpad pinch as ctrl+wheel too. As in VS
    // Code, a gesture that began as a scroll stays one: Cmd pressed while
    // the page still moves (a trackpad's glide) doesn't turn it into a zoom.
    // Only a real scroll marks one: a skipped zoom step must not, or a
    // pinch begun just after a scroll would be skipped to its end.
    // Chromium's pinch (Windows' trackpad) is ctrl+wheel in fractions of a
    // line, a mouse wheel's whole steps; a pinch is never a scroll's tail.
    let lastScroll = -Infinity;
    const onWheel = (e: WheelEvent) => {
      const modified = e.metaKey || e.ctrlKey;
      if (!modified) {
        lastScroll = e.timeStamp;
        return;
      }
      // Mid-pinch, a step that happens to be whole is still the pinch's.
      const pinch =
        e.ctrlKey &&
        (!Number.isInteger(e.deltaY) || preview !== null || live !== null);
      if (!pinch && e.timeStamp - lastScroll < SCROLL_GESTURE_MS) return;
      if (pinch && pinchPreview(e)) return;
      // A pinch moves in small steps: snapped, each would fall back.
      if (!setZoom((z) => z * Math.exp(-e.deltaY * 0.0015), !pinch, e)) return;
      e.preventDefault();
      if (pinch) settleWhenStill(e, target);
    };

    // A pinch with no preview (Source, split view) zooms live, unsnapped:
    // once it rests, it lands snapped, as a gesture's end has it.
    const settleWhenStill = (at: WheelEvent, tab: HTMLElement | null) => {
      const point = { clientX: at.clientX, clientY: at.clientY };
      clearTimeout(pinchRest);
      pinchRest = setTimeout(
        () => setZoom((z) => z, true, point, tab),
        PINCH_REST_MS,
      );
    };

    // Chromium's pinch, laid out live (or as a preview) until it rests.
    const pinchPreview = (e: WheelEvent): boolean => {
      if (!preview && !live) {
        const tab = zoomTab(e.clientX, e.clientY);
        const base = tab ? contentZoom(tab) : 1;
        if (tab && !startLive(tab, base, e.clientX, e.clientY))
          preview = startPreview(tab, base, e.clientX, e.clientY);
        if (!preview && !live) return false;
        zoomRef.current = base;
      }
      e.preventDefault();
      const zoom = zoomRef.current * Math.exp(-e.deltaY * 0.0015);
      if (live) liveTo(zoom, e.clientX, e.clientY);
      else previewTo(zoom);
      clearTimeout(pinchRest);
      pinchRest = setTimeout(landPinch, PINCH_REST_MS);
      return true;
    };
    const landPinch = () => {
      landLive();
      commitPreview();
    };

    window.addEventListener("gesturestart", onGestureStart);
    window.addEventListener("gesturechange", onGestureChange);
    window.addEventListener("gestureend", onGestureEnd);
    window.addEventListener("wheel", onWheel, { passive: false });
    // A pinch whose end the window never hears (it lost the focus) lands
    // as it is, rather than staying drawn over the old layout.
    window.addEventListener("blur", landPinch);

    const unlistenMenu = unlistenAll(
      listenToThisWindow("menu-zoom-in", () => setZoom((z) => z * MENU_STEP)),
      listenToThisWindow("menu-zoom-out", () => setZoom((z) => z / MENU_STEP)),
      listenToThisWindow("menu-zoom-reset", () => setZoom(() => 1)),
    );

    return () => {
      window.removeEventListener("gesturestart", onGestureStart);
      window.removeEventListener("gesturechange", onGestureChange);
      window.removeEventListener("gestureend", onGestureEnd);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("blur", landPinch);
      unlistenTouchPinch();
      fingers.stop();
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(pinchRest);
      if (preview) endPreview(preview);
      landLive();
      clearTimeout(persistTimer);
      unregisterFlush();
      unlistenMenu();
    };
    // Mount-only: everything reactive comes in through the refs above.
  }, []);
}
