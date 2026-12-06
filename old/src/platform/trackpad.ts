import { createSubscribers } from "../utils/store";
import { thisWindow } from "./this-window";

/**
 * A Mac trackpad's fingers, put down for a scroll or a pinch and lifted,
 * as the native side tells it (trackpad.rs): what wheel events never say,
 * and what WebKit's gesture events stop saying once the page has moved
 * out from under a pinch. Heard while something listens; a scroll's
 * finger null until the native side has said anything.
 */
let down: boolean | null = null;

const { subscribe, publish } = createSubscribers<[boolean]>(() => {
  const off = thisWindow()
    .listen<boolean>("trackpad-touch", (event) => {
      down = event.payload;
      publish(down);
    })
    .catch(() => () => {});
  return () => void off.then((stop) => stop());
});

export const onTrackpadTouch = subscribe;

/** Whether the finger is on the trackpad; null when this isn't known. */
export function fingerDown(): boolean | null {
  return down;
}

const pinch = createSubscribers<[boolean]>(() => {
  const off = thisWindow()
    .listen<boolean>("trackpad-pinch", (event) => pinch.publish(event.payload))
    .catch(() => () => {});
  return () => void off.then((stop) => stop());
});

/** A pinch's fingers put down (true) and lifted (false). */
export const onTrackpadPinch = pinch.subscribe;

const magnify = createSubscribers<[number]>(() => {
  const off = thisWindow()
    .listen<number>("trackpad-magnify", (event) =>
      magnify.publish(event.payload),
    )
    .catch(() => () => {});
  return () => void off.then((stop) => stop());
});

/** A pinch's step: how much further the fingers spread, of what they had
 *  (0.01: a hundredth wider). A pinch's scale is the product of one more
 *  than each, as WebKit's gesture events have it. */
export const onTrackpadMagnify = magnify.subscribe;
