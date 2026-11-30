// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ pinchFromTouches: false }));
vi.mock("../platform/capabilities", async (actual) => ({
  ...(await actual<object>()),
  get pinchFromTouches() {
    return platform.pinchFromTouches;
  },
}));
const { openDiagramViewer } = await import("./diagram-zoom");

/** The viewer fills an 800 by 600 window; the drawing is 200 by 100,
 *  drawn where its transform puts it. */
beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this.classList.contains("diagram-viewer-drawing")) {
        const [, x, y, scale] = (this as HTMLElement).style.transform
          .match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/)!
          .map(Number);
        return new DOMRect(x, y, 200 * scale, 100 * scale);
      }
      return new DOMRect(0, 0, 800, 600);
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  platform.pinchFromTouches = false;
});

function open() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const frame = document.createElement("div");
  frame.append(svg);
  document.body.append(frame);
  const close = openDiagramViewer(svg, frame);
  const layer = document.querySelector<HTMLElement>(".diagram-viewer")!;
  const drawing = layer.querySelector<HTMLElement>(".diagram-viewer-drawing")!;
  return { close, layer, drawing };
}

const scaleOf = (drawing: HTMLElement) =>
  Number(drawing.style.transform.match(/scale\(([-\d.e]+)\)/)![1]);

it("zooms on a pinch whose gesture events carry no point, as an iPhone's", () => {
  const { close, layer, drawing } = open();
  const before = scaleOf(drawing);
  for (const [type, scale] of [
    ["gesturestart", 1],
    ["gesturechange", 2],
  ] as const)
    layer.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), { scale }),
    );
  expect(drawing.style.transform).not.toMatch(/NaN/);
  expect(scaleOf(drawing)).toBeCloseTo(before * 2);
  close();
});
