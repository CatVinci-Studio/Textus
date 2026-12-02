// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { passInput } from "./frame-input";
import { FRAME_PRESS } from "./pressed-blocks";

function frameAt(left: number, top: number) {
  const frame = document.createElement("iframe");
  frame.getBoundingClientRect = () => ({ left, top }) as DOMRect;
  document.body.append(frame);
  return frame;
}

it("takes a page's right-click to the frame, where the window's menu is", () => {
  const frame = frameAt(100, 50);
  const seen = vi.fn();
  frame.addEventListener("contextmenu", (e) =>
    seen([(e as MouseEvent).clientX, (e as MouseEvent).clientY]),
  );
  passInput(frame, { kind: "contextMenu", x: 5, y: 7 });
  expect(seen).toHaveBeenCalledWith([105, 57]);
});

it("tells a finger's press in the page as the frame's", () => {
  const frame = frameAt(0, 0);
  const pressed = vi.fn();
  document.addEventListener(FRAME_PRESS, pressed);
  passInput(frame, { kind: "pressed" });
  expect(pressed).toHaveBeenCalledTimes(1);
});

it("lets the frame's host act on a kind of its own, and ignores kinds it doesn't know", () => {
  const frame = frameAt(0, 0);
  const close = vi.fn();
  passInput(frame, { kind: "menuClose" }, { menuClose: close });
  expect(close).toHaveBeenCalledTimes(1);
  expect(() => passInput(frame, { kind: "toString" })).not.toThrow();
  expect(() => passInput(frame, { kind: "nothing" })).not.toThrow();
});

it("passes a page's mod+wheel to the window as its own", () => {
  const frame = frameAt(10, 20);
  const wheel = vi.fn();
  window.addEventListener("wheel", (e) =>
    wheel([e.deltaY, e.ctrlKey, e.clientX, e.clientY]),
  );
  passInput(frame, {
    kind: "zoomWheel",
    deltaY: -3,
    ctrlKey: true,
    x: 1,
    y: 2,
  });
  expect(wheel).toHaveBeenCalledWith([-3, true, 11, 22]);
});
