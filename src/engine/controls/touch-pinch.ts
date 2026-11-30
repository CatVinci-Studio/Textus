/** Where a pinch is and how far it has spread, as WebKit's gesture events
 *  tell it: `scale` from the pinch's start. */
export interface PinchAt {
  clientX: number;
  clientY: number;
  scale: number;
}

/** A point on screen. */
type Point = Pick<PinchAt, "clientX" | "clientY">;

/** Where a gesture event is: its own point, else `fallback`'s. iOS's
 *  gesture events, unlike a Mac trackpad's, carry none. */
export function gesturePoint(
  event: Partial<Point>,
  fallback: () => Point,
): Point {
  const { clientX, clientY } = event;
  return Number.isFinite(clientX) && Number.isFinite(clientY)
    ? { clientX: clientX!, clientY: clientY! }
    : fallback();
}

/** The middle of the last two fingers seen on `target`, kept as they move:
 *  where a pinch whose gesture events say nothing of it is. */
export function watchFingers(target: EventTarget): {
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
export function listenToTouchPinch(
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
