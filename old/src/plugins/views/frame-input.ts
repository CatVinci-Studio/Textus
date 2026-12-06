import { asDrawn, zoomedRectScale } from "../../engine/zoom/zoomed-rects";
import { FRAME_PRESS } from "./pressed-blocks";

/**
 * A plugin page's input the window acts on: the page's events stay in its
 * frame, so its runtime tells the window each as one `input` message, its
 * `kind` naming the entry of INPUT that acts on it. A pinch or mod+wheel
 * over a page zooms as anywhere else; a page drawn in the document is kept
 * out of the CSS zoom (plugin-code-blocks.css), where WebKit lays a frame out
 * at the wrong width and draws it blurred, and is told the zoom to draw at
 * instead (contentZoom, in tab-zoom.ts).
 */

interface Point {
  x?: unknown;
  y?: unknown;
}

/** Where in the window a point of `frame`'s page is: the frame's box as
 *  drawn, which an engine may report unzoomed inside the document. */
export function inWindow(frame: HTMLElement, at: Point) {
  const box = asDrawn(frame.getBoundingClientRect(), zoomedRectScale(frame));
  return {
    clientX: box.left + (typeof at.x === "number" ? at.x : 0),
    clientY: box.top + (typeof at.y === "number" ? at.y : 0),
  };
}

/** A page's mod+wheel, as the window's own. */
function passZoomWheel(
  frame: HTMLElement,
  params: Point & { deltaY?: unknown; ctrlKey?: unknown; metaKey?: unknown },
): void {
  window.dispatchEvent(
    new WheelEvent("wheel", {
      ...inWindow(frame, params),
      deltaY: typeof params.deltaY === "number" ? params.deltaY : 0,
      ctrlKey: params.ctrlKey === true,
      metaKey: params.metaKey === true,
      cancelable: true,
    }),
  );
}

const GESTURES = new Set(["gesturestart", "gesturechange", "gestureend"]);

/** A page's pinch (WebKit's gesture events), as the window's own. */
function passZoomGesture(
  frame: HTMLElement,
  params: Point & { type?: unknown; scale?: unknown },
): void {
  if (typeof params.type !== "string" || !GESTURES.has(params.type)) return;
  const event = new Event(params.type, { cancelable: true });
  Object.assign(event, {
    ...inWindow(frame, params),
    scale: typeof params.scale === "number" ? params.scale : 1,
  });
  window.dispatchEvent(event);
}

/** A page's input as its runtime sends it. */
export type PageInput = Point & Record<string, unknown> & { kind?: unknown };

type Act = (frame: HTMLElement, input: PageInput) => void;

const INPUT: Record<string, Act> = {
  zoomWheel: passZoomWheel,
  zoomGesture: passZoomGesture,
  // A right-click the page didn't answer, for the menu around the frame.
  contextMenu: (frame, at) =>
    frame.dispatchEvent(
      new MouseEvent("contextmenu", {
        ...inWindow(frame, at),
        bubbles: true,
        cancelable: true,
        button: 2,
      }),
    ),
  // A finger's press: a block shows its tools then (pressed-blocks.ts).
  pressed: (frame) =>
    frame.dispatchEvent(new CustomEvent(FRAME_PRESS, { bubbles: true })),
};

/** Acts on a page's input: by `own`, the frame's host's acts (closing the
 *  menu it drew over the page), else the window's. */
export function passInput(
  frame: HTMLElement,
  input: PageInput,
  own: Record<string, Act> = {},
): void {
  const kind = String(input.kind);
  const act = Object.prototype.hasOwnProperty.call(own, kind)
    ? own[kind]
    : Object.prototype.hasOwnProperty.call(INPUT, kind)
      ? INPUT[kind]
      : undefined;
  act?.(frame, input);
}
