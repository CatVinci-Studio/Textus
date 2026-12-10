/**
 * A pinch, whichever way the engine tells it, as one start, changes and an
 * end: WebKit's gesture events (a Mac's trackpad, an iPhone, an iPad, and a
 * plugin frame's passed on as the window's), or two fingers' touches where
 * a web view sends none (Android's). The window's zoom and the diagram
 * viewer listen through listenToPinch and nothing else.
 */
import { pinchFromTouches } from "../../platform/capabilities";

/** Where a pinch is and how far it has spread: `scale` from its start. */
export interface PinchAt {
  clientX: number;
  clientY: number;
  scale: number;
}

/** A point on screen. */
type Point = Pick<PinchAt, "clientX" | "clientY">;

/** Where a gesture event is: its own point, else `fallback`'s. iOS's
 *  gesture events, unlike a Mac trackpad's, carry none. */
function gesturePoint(event: Partial<Point>, fallback: () => Point): Point {
  const { clientX, clientY } = event;
  return Number.isFinite(clientX) && Number.isFinite(clientY)
    ? { clientX: clientX!, clientY: clientY! }
    : fallback();
}

/** The middle of the last two fingers seen on `target`, kept as they move:
 *  where a pinch whose gesture events say nothing of it is. */
function watchFingers(target: EventTarget): {
  middle: () => Point | null;
  stop: () => void;
} {
  let middle: Point | null = null;
  const seen = (event: Event) => {
    const { touches } = event as TouchEvent;
    if (!touches || touches.length < 2) return;
    const { clientX, clientY } = spreadOf(touches, 0);
    middle = { clientX, clientY };
  };
  // Caught on the way down: whatever takes the touch can't hide it.
  const options = { capture: true, passive: true };
  target.addEventListener("touchstart", seen, options);
  target.addEventListener("touchmove", seen, options);
  return {
    middle: () => middle,
    stop: () => {
      target.removeEventListener("touchstart", seen, options);
      target.removeEventListener("touchmove", seen, options);
    },
  };
}

export interface PinchHandlers {
  /** False: not a pinch to take here; the touch is left as it was. */
  start(at: PinchAt): boolean;
  change(at: PinchAt): void;
  end(at: PinchAt): void;
}

function spreadOf(
  touches: TouchList,
  apart0: number,
): PinchAt & { apart: number } {
  const a = touches[0];
  const b = touches[1];
  const apart = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  return {
    apart,
    clientX: (a.clientX + b.clientX) / 2,
    clientY: (a.clientY + b.clientY) / 2,
    scale: apart0 > 0 ? apart / apart0 : 1,
  };
}

/**
 * Two fingers' pinch read from their touches, for a web view that sends
 * neither gesture events nor a ctrl+wheel for it (Android's): their
 * spread is the scale, their middle the point. Returns the unlisten.
 */
function listenToTouchPinch(
  target: EventTarget,
  pinch: PinchHandlers,
): () => void {
  let apart0 = 0;
  let last: PinchAt | null = null;
  const end = () => {
    if (last) pinch.end(last);
    last = null;
  };
  const onStart = (e: Event) => {
    const event = e as TouchEvent;
    end();
    if (event.touches.length !== 2 || event.defaultPrevented) return;
    const at = spreadOf(event.touches, 0);
    if (!(at.apart > 0)) return;
    apart0 = at.apart;
    const first = { ...at, scale: 1 };
    if (pinch.start(first)) last = first;
  };
  // Passive, so a one-finger scroll never waits on the page: Android's
  // root takes neither a pinch nor two fingers' pan (touch-action).
  const onMove = (e: Event) => {
    const event = e as TouchEvent;
    if (!last || event.touches.length !== 2) return;
    const { apart, ...at } = spreadOf(event.touches, apart0);
    if (!(apart > 0)) return;
    last = at;
    pinch.change(at);
  };
  const onEnd = (e: Event) => {
    const event = e as TouchEvent;
    if (event.touches.length < 2) end();
  };
  target.addEventListener("touchstart", onStart);
  target.addEventListener("touchmove", onMove, { passive: true });
  target.addEventListener("touchend", onEnd);
  target.addEventListener("touchcancel", end);
  return () => {
    target.removeEventListener("touchstart", onStart);
    target.removeEventListener("touchmove", onMove);
    target.removeEventListener("touchend", onEnd);
    target.removeEventListener("touchcancel", end);
  };
}

const GESTURES = ["gesturestart", "gesturechange", "gestureend"] as const;

/**
 * Listens on `target` for a pinch from any source; returns the unlisten.
 * `middle` is where a pinch is when nothing says (an iPhone's gesture
 * events before a finger is seen). `own` keeps the pinch from the window's
 * zoom further up (the diagram viewer's).
 */
export function listenToPinch(
  target: EventTarget,
  pinch: PinchHandlers,
  middle: () => Point,
  own = false,
): () => void {
  const fingers = watchFingers(target);
  let taken = false;
  const onGesture = (e: Event) => {
    e.preventDefault();
    if (own) e.stopPropagation();
    const { scale } = e as Event & PinchAt;
    const point = gesturePoint(
      e as Event & Partial<PinchAt>,
      () => fingers.middle() ?? middle(),
    );
    const at = { scale: Number.isFinite(scale) ? scale : 1, ...point };
    if (e.type === "gesturestart") taken = pinch.start(at);
    else if (!taken) return;
    else if (e.type === "gestureend") {
      taken = false;
      pinch.end(at);
    } else pinch.change(at);
  };
  for (const type of GESTURES) target.addEventListener(type, onGesture);
  const stopTouches = pinchFromTouches
    ? listenToTouchPinch(target, pinch)
    : () => {};
  const keep = (e: Event) => e.stopPropagation();
  if (own && pinchFromTouches) target.addEventListener("touchstart", keep);
  return () => {
    for (const type of GESTURES) target.removeEventListener(type, onGesture);
    stopTouches();
    fingers.stop();
    target.removeEventListener("touchstart", keep);
  };
}
