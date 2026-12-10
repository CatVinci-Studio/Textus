// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pinchFromTouches: true,
}));
const { listenToPinch } = await import("./pinch-input");

function fingers(type: string, apart: number, count = 2): Event {
  const event = new Event(type, { cancelable: true });
  const touches = [
    { clientX: 100, clientY: 200 },
    { clientX: 100 + apart, clientY: 200 },
  ].slice(0, count);
  Object.assign(event, { touches });
  window.dispatchEvent(event);
  return event;
}

function gesture(type: string, scale: number, at?: object): Event {
  const event = new Event(type, { cancelable: true, bubbles: true });
  Object.assign(event, { scale }, at);
  window.dispatchEvent(event);
  return event;
}

const nowhere = () => ({ clientX: -1, clientY: -1 });

describe("one pinch from every source", () => {
  it("reads two fingers' spread as a pinch's scale about their middle", () => {
    const start = vi.fn(() => true);
    const change = vi.fn();
    const end = vi.fn();
    const stop = listenToPinch(window, { start, change, end }, nowhere);
    fingers("touchstart", 100);
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ clientX: 150, clientY: 200, scale: 1 }),
    );
    const move = fingers("touchmove", 200);
    expect(change).toHaveBeenLastCalledWith({
      clientX: 200,
      clientY: 200,
      scale: 2,
    });
    // Passive: touch-action keeps the page from panning and zooming.
    expect(move.defaultPrevented).toBe(false);
    fingers("touchend", 0, 1);
    expect(end).toHaveBeenCalledWith(expect.objectContaining({ scale: 2 }));
    stop();
  });

  it("leaves a pinch the zoom doesn't take, and one finger, to the page", () => {
    const change = vi.fn();
    const stop = listenToPinch(
      window,
      { start: () => false, change, end: vi.fn() },
      nowhere,
    );
    fingers("touchstart", 100);
    expect(fingers("touchmove", 200).defaultPrevented).toBe(false);
    fingers("touchstart", 0, 1);
    expect(fingers("touchmove", 0, 1).defaultPrevented).toBe(false);
    gesture("gesturestart", 1);
    gesture("gesturechange", 2);
    expect(change).not.toHaveBeenCalled();
    stop();
  });

  it("gives a gesture event's own point, else the fingers' middle, else the fallback's", () => {
    const change = vi.fn();
    const stop = listenToPinch(
      window,
      { start: () => true, change, end: vi.fn() },
      nowhere,
    );
    gesture("gesturestart", 1);
    gesture("gesturechange", 1.5);
    expect(change).toHaveBeenLastCalledWith({ ...nowhere(), scale: 1.5 });
    // A Mac's trackpad says where; an iPhone's says nothing.
    gesture("gesturechange", 1.6, { clientX: 5, clientY: 6 });
    expect(change).toHaveBeenLastCalledWith({
      clientX: 5,
      clientY: 6,
      scale: 1.6,
    });
    fingers("touchstart", 100);
    gesture("gesturechange", 1.7);
    expect(change).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientX: 150, clientY: 200, scale: 1.7 }),
    );
    expect(gesture("gestureend", 1.7).defaultPrevented).toBe(true);
    stop();
  });

  it("keeps a viewer's own pinch from the window's zoom", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const windowHeard = vi.fn();
    window.addEventListener("gesturechange", windowHeard);
    const stop = listenToPinch(
      layer,
      { start: () => true, change: vi.fn(), end: vi.fn() },
      nowhere,
      true,
    );
    const event = new Event("gesturechange", { bubbles: true });
    Object.assign(event, { scale: 2 });
    layer.dispatchEvent(event);
    expect(windowHeard).not.toHaveBeenCalled();
    window.removeEventListener("gesturechange", windowHeard);
    stop();
  });
});
