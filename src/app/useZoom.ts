import { useEffect, useRef } from "react";
import { onFlush } from "../storage/pending-writes";
import { caretStaysWhereTextWas } from "../platform/capabilities";
import { listenToPinch, type PinchAt } from "../engine/controls/pinch-input";
import type { Anchor } from "../engine/scroll/anchor";
import { ownerOf, type ScrollOwner } from "../engine/scroll/scroll-owner";
import { changeAll } from "../engine/scroll/owner-changes";
import { holdSource, zoomAnchor } from "./zoom-hold";
import { startLivePinch, type LivePinch } from "./live-pinch";
import { listenToThisWindow, unlistenAll } from "../platform/events";
import { onTrackpadMagnify, onTrackpadPinch } from "../platform/trackpad";
import { allZoomPanes, zoomHeld, zoomPanesOf } from "../engine/zoom/zoom-panes";
import { caretAgain, zoomPane, zoomTab } from "./zoom-target";
import { contentZoom, MAX_ZOOM, MIN_ZOOM } from "../engine/zoom/tab-zoom";
import {
  clearTabZooms,
  keepWindowZoomIn,
  setTabZoom,
  setWindowZoom,
  zoomChange,
  zoomLanded,
} from "../engine/zoom/tab-zoom";
import { ZOOM_REST_MS } from "../utils/timing";
import { windowTabs } from "../engine/layout/store";

/// Document zoom, each tab its own (or, with zoomTogether, all documents
/// one), scoped to the editor content; the window chrome stays at 100%. Published as `--content-zoom` on the tab's own
/// element (the window's default on the root, for tabs not zoomed yet).
/// Fed by trackpad pinch, mod+wheel and the View menu; a tab that shows no
/// document (Settings, an AI conversation) isn't zoomed, nor a plugin's page
/// unless it asked to be (its zoom then its own to draw by).

/// Multiplicative step for the menu/keyboard Zoom In/Out items.
const MENU_STEP = 1.1;
/// Wheel events this close together are one gesture: a scroll's own carry
/// on as a scroll, whatever key goes down meanwhile.
const SCROLL_GESTURE_MS = 250;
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
    zoomLanded();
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

    const apply = () => {
      const tab = target;
      if (!tab) return;
      zoomTo(tab);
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
        zoomHeld(tab.dataset.tabId!, pane);
        const box = pane.scroller.getBoundingClientRect();
        const line = Math.min(
          box.bottom,
          Math.max(box.top, anchorClientY ?? box.top + box.height / 2),
        );
        const owner = ownerOf(pane.scroller);
        if (pane.kind === "source")
          mutate = () =>
            holdSource(pane.scroller, pane.view, line, prev, next, setZoomVar);
        else if (pane.kind === "rendered" && owner) {
          const held = zoomAnchor(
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

    let pinchRest: ReturnType<typeof setTimeout> | undefined;
    // A pinch laid out live (live-pinch.ts): the rendered pane, each frame.
    let live: LivePinch | null = null;
    let liveFrame = 0;

    // Saves a pending zoom, from the timer or when the window closes: the
    // zoom new tabs start at. Tabs on the old default keep it.
    const persistNow = () => {
      // Mid-pinch the zoom is a half-way one, laid out on the kept blocks
      // alone: set on the window, it would be laid out under the pinch's
      // rule. The pinch's landing asks for the save again.
      if (persistTimer === undefined || live) return;
      clearTimeout(persistTimer);
      persistTimer = undefined;
      // Each on its own: the tabs on the old default keep it. Together, the
      // window's one zoom is every tab's.
      if (!togetherRef.current)
        keepWindowZoomIn(windowTabs().map((tab) => tab.id));
      setWindowZoom(zoomRef.current);
      persistRef.current(zoomRef.current);
      zoomLanded();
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
      // A pinch still on lands first: any other zoom would be laid out
      // under its rule and take over the zoom it was to land at.
      landLive();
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
      persistTimer = setTimeout(persistNow, ZOOM_REST_MS);
      return true;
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
      if (live) liveTo(base);
      return live;
    };
    // Lands a live pinch, snapped, the fingers' character held: at the
    // gesture's end in the page's next frame, with what waited to be
    // drawn; before anything else that zooms (`now`), at once.
    const landLive = (now = true) => {
      const pinch = live;
      if (!pinch) return;
      live = null;
      cancelAnimationFrame(liveFrame);
      liveFrame = 0;
      clearTimeout(pinchRest);
      const zoom = (zoomRef.current = snap(zoomRef.current));
      pinch.end(() => zoomOfTab(pinch.tab)(zoom), now);
      if (caretStaysWhereTextWas) caretAgain(pinch.tab);
      clearTimeout(persistTimer);
      persistTimer = setTimeout(persistNow, ZOOM_REST_MS);
    };
    // A frame at the latest zoom asked: laid out, or drawn as a picture of
    // the last layout while that one's overrun is paid back - then another
    // frame, which lays it out, fingers moving or not.
    const liveStep = () => {
      liveFrame = 0;
      if (live && !live.to(zoomRef.current))
        liveFrame = requestAnimationFrame(liveStep);
    };
    const liveTo = (zoom: number) => {
      zoomRef.current = clamp(zoom);
      if (!liveFrame) liveFrame = requestAnimationFrame(liveStep);
    };

    // The restored zoom is the starting state, not a step to anchor.
    if (zoomRef.current !== 1) setWindowZoom(zoomRef.current);

    // A pinch: scale is cumulative from its start, so the zoom then is the
    // base it multiplies. WebKit's gesture events (a trackpad, an iPhone)
    // or, where a web view has none, two fingers' touches.
    let pinchBase = 1;
    let pinchTab: HTMLElement | null = null;
    // Where the pinch was last heard.
    let pinchPoint = { clientX: 0, clientY: 0 };
    // The pinch's scale by the Mac's own steps, and whether this pinch
    // goes by them.
    let macScale = 1;
    let byMac = false;
    const pinchStart = ({ clientX, clientY }: PinchAt) => {
      pinchPoint = { clientX, clientY };
      byMac = false;
      pinchTab = zoomTab(clientX, clientY);
      pinchBase = pinchTab ? contentZoom(pinchTab) : 1;
      landLive();
      if (pinchTab) startLive(pinchTab, pinchBase, clientX, clientY);
      return pinchTab !== null;
    };
    // The pinch at `scale` of where it began, about where it was last heard.
    const pinchTo = (scale: number) => {
      if (scale > 0 && live) liveTo(pinchBase * scale);
      else if (scale > 0 && pinchTab)
        setZoom(() => pinchBase * scale, false, pinchPoint, pinchTab);
    };
    const pinchChange = (at: PinchAt) => {
      pinchPoint = { clientX: at.clientX, clientY: at.clientY };
      // Once the Mac itself tells the steps, they are the pinch's.
      if (!byMac) pinchTo(at.scale);
    };
    const pinchEnd = (at: PinchAt) => {
      // Landed in the page's next frame (the scroll owner's), the last
      // step's zoom with it.
      if (live) landLive(false);
      else if (pinchTab) setZoom(() => zoomRef.current, true, at, pinchTab);
      pinchTab = null;
    };
    // Where a pinch that says nothing of it is: the middle of the pane.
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
    const unlistenPinch = listenToPinch(
      window,
      { start: pinchStart, change: pinchChange, end: pinchEnd },
      middleOfPane,
    );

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
      const pinch = e.ctrlKey && (!Number.isInteger(e.deltaY) || live !== null);
      if (!pinch && e.timeStamp - lastScroll < SCROLL_GESTURE_MS) return;
      if (pinch && pinchLive(e)) return;
      // A pinch moves in small steps: snapped, each would fall back.
      if (!setZoom((z) => z * Math.exp(-e.deltaY * 0.0015), !pinch, e)) return;
      e.preventDefault();
      if (pinch) settleWhenStill(e, target);
    };

    // A pinch not laid out live (Source, split view) zooms whole, unsnapped:
    // once it rests, it lands snapped, as a gesture's end has it.
    const settleWhenStill = (at: WheelEvent, tab: HTMLElement | null) => {
      const point = { clientX: at.clientX, clientY: at.clientY };
      clearTimeout(pinchRest);
      pinchRest = setTimeout(
        () => setZoom((z) => z, true, point, tab),
        PINCH_REST_MS,
      );
    };

    // Chromium's pinch, laid out live until it rests.
    const pinchLive = (e: WheelEvent): boolean => {
      if (!live) {
        const tab = zoomTab(e.clientX, e.clientY);
        const base = tab ? contentZoom(tab) : 1;
        if (!tab || !startLive(tab, base, e.clientX, e.clientY)) return false;
        zoomRef.current = base;
      }
      e.preventDefault();
      liveTo(zoomRef.current * Math.exp(-e.deltaY * 0.0015));
      clearTimeout(pinchRest);
      pinchRest = setTimeout(landPinch, PINCH_REST_MS);
      return true;
    };
    const landPinch = () => landLive(false);

    // The pinch as the Mac itself tells it (trackpad.rs): WebKit drops the
    // rest of one, its end too, once what it began over has slid out from
    // under the fingers (a plugin's page, the document shrinking) - the
    // zoom stopped following them, and the page stayed drawn as the pinch
    // left it. Its steps multiply up to the scale WebKit's events give,
    // so from the first one heard they are the pinch's, and WebKit's own
    // only say where it is.
    const stopMacPinch = onTrackpadPinch((down) => {
      if (down) {
        macScale = 1;
        byMac = false;
      } else if (pinchTab) pinchEnd({ ...pinchPoint, scale: 1 });
    });
    const stopMacSteps = onTrackpadMagnify((step) => {
      macScale *= 1 + step;
      if (!pinchTab) return;
      byMac = true;
      pinchTo(macScale);
    });
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("blur", landPinch);

    const unlistenMenu = unlistenAll(
      listenToThisWindow("menu-zoom-in", () => setZoom((z) => z * MENU_STEP)),
      listenToThisWindow("menu-zoom-out", () => setZoom((z) => z / MENU_STEP)),
      listenToThisWindow("menu-zoom-reset", () => setZoom(() => 1)),
    );

    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("blur", landPinch);
      stopMacPinch();
      stopMacSteps();
      unlistenPinch();
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(pinchRest);
      landLive();
      clearTimeout(persistTimer);
      unregisterFlush();
      unlistenMenu();
    };
    // Mount-only: everything reactive comes in through the refs above.
  }, []);
}
