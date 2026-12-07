import { useEffect, useRef } from "react";
import { onFlush } from "../platform/storage/pending-writes";
import { caretStaysWhereTextWas } from "../platform/capabilities";
import { listenToPinch, type PinchAt } from "../ui/controls/pinch-input";
import type { Anchor } from "../ui/scroll/anchor";
import { ownerOf, type ScrollOwner } from "../ui/scroll/scroll-owner";
import { changeAll } from "../ui/scroll/owner-changes";
import { holdSource, zoomAnchor } from "./zoom-hold";
import { ZOOM_EVENT } from "../platform/utils/events";
import { onTrackpadMagnify, onTrackpadPinch } from "../platform/trackpad";
import { allZoomPanes, zoomHeld, zoomPanesOf } from "../ui/zoom/zoom-panes";
import { caretAgain, zoomPane, zoomTab } from "./zoom-target";
import { contentZoom, MAX_ZOOM, MIN_ZOOM } from "../ui/zoom/tab-zoom";
import {
  clearTabZooms,
  hearZoomAsked,
  keepWindowZoomIn,
  pinchBegins,
  setTabZoom,
  setWindowZoom,
  zoomChange,
  zoomLanded,
} from "../ui/zoom/tab-zoom";
import { zoomStep } from "../ui/zoom/zoom-steps";
import { ZOOM_REST_MS } from "../platform/utils/timing";
import { windowTabs } from "../ui/layout/store";
import { tabElement } from "../ui/layout/tab-element";

/// Document zoom, each tab its own (or, with zoomTogether, all documents
/// one), scoped to the editor content; the window chrome stays at 100%. Published as `--content-zoom` on the tab's own
/// element (the window's default on the root, for tabs not zoomed yet).
/// Fed by trackpad pinch, mod+wheel and the View menu; a tab that shows no
/// document (Settings, an AI conversation) isn't zoomed, nor a plugin's page
/// unless it asked to be (its zoom then its own to draw by).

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
    // A pinch told by the wheel (Chromium) is on until it rests.
    let wheelPinch = false;

    // Saves a pending zoom, from the timer or when the window closes: the
    // zoom new tabs start at. Tabs on the old default keep it.
    const persistNow = () => {
      if (persistTimer === undefined) return;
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

    // The restored zoom is the starting state, not a step to anchor.
    if (zoomRef.current !== 1) setWindowZoom(zoomRef.current);

    // A pinch: scale is cumulative from its start, so the zoom then is the
    // base it multiplies. WebKit's gesture events (a trackpad, an iPhone)
    // or, where a web view has none, two fingers' touches.
    let pinchBase = 1;
    let pinchTab: HTMLElement | null = null;
    // Where the pinch began: the text there stays there, though the
    // fingers drift (a zoom about each step's own point would pan it).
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
      // What floats over the text (a hover card, a list) goes.
      if (pinchTab) pinchBegins();
      return pinchTab !== null;
    };
    // The pinch at `scale` of where it began, about where it began.
    const pinchTo = (scale: number) => {
      // Every step is laid out: the text is drawn at the size it has.
      if (scale > 0 && pinchTab)
        setZoom(() => pinchBase * scale, false, pinchPoint, pinchTab);
    };
    const pinchChange = (at: PinchAt) => {
      // Once the Mac itself tells the steps, they are the pinch's.
      if (!byMac) pinchTo(at.scale);
    };
    const pinchEnd = () => {
      if (pinchTab) setZoom(() => zoomRef.current, true, pinchPoint, pinchTab);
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
      const pinch = e.ctrlKey && (!Number.isInteger(e.deltaY) || wheelPinch);
      if (!pinch && e.timeStamp - lastScroll < SCROLL_GESTURE_MS) return;
      // A pinch moves in small steps: snapped, each would fall back.
      if (!setZoom((z) => z * Math.exp(-e.deltaY * 0.0015), !pinch, e)) return;
      e.preventDefault();
      if (pinch) settleWhenStill(e, target);
    };

    // A wheel pinch zooms unsnapped: once it rests, it lands snapped, as a
    // gesture's end has it.
    const settleWhenStill = (at: WheelEvent, tab: HTMLElement | null) => {
      const point = { clientX: at.clientX, clientY: at.clientY };
      if (!wheelPinch) pinchBegins();
      wheelPinch = true;
      clearTimeout(pinchRest);
      pinchRest = setTimeout(() => {
        wheelPinch = false;
        setZoom((z) => z, true, point, tab);
      }, PINCH_REST_MS);
    };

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
      } else if (pinchTab) pinchEnd();
    });
    const stopMacSteps = onTrackpadMagnify((step) => {
      macScale *= 1 + step;
      if (!pinchTab) return;
      byMac = true;
      pinchTo(macScale);
    });
    window.addEventListener("wheel", onWheel, { passive: false });

    const unhearAsked = hearZoomAsked((id, zoom) => {
      const tab = tabElement(id);
      if (tab) setZoom(() => zoom, true, null, tab);
    });
    // View › Zoom In, Zoom Out, Actual Size (commands/runners.ts).
    const onZoomAsked = (e: Event) => {
      const how = (e as CustomEvent<string>).detail;
      if (how === "reset") setZoom(() => 1);
      else setZoom((z) => zoomStep(z, how === "in" ? 1 : -1));
    };
    window.addEventListener(ZOOM_EVENT, onZoomAsked);

    return () => {
      window.removeEventListener("wheel", onWheel);
      stopMacPinch();
      stopMacSteps();
      unlistenPinch();
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(pinchRest);
      clearTimeout(persistTimer);
      unregisterFlush();
      window.removeEventListener(ZOOM_EVENT, onZoomAsked);
      unhearAsked();
    };
    // Mount-only: everything reactive comes in through the refs above.
  }, []);
}
