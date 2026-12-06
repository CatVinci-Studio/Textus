// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  asDrawn,
  boxesDrawnInZoom,
  forgetZoomProbe,
  rectsPerCssPx,
  zoomedRectScale,
} from "./zoomed-rects";
import { setWindowZoom } from "./tab-zoom";
import { standIn } from "../../utils/stand-in";

/** The engine's probe box reads `width` px wide inside `zoom: 2`. */
function engineReads(width: number) {
  forgetZoomProbe();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width,
  } as DOMRect);
}

function inDocument(): HTMLElement {
  const column = document.createElement("div");
  column.className = "milkdown";
  const el = document.createElement("p");
  column.append(el);
  document.body.append(column);
  return el;
}

afterEach(() => {
  vi.restoreAllMocks();
  setWindowZoom(1);
  forgetZoomProbe();
  document.body.replaceChildren();
});

describe("boxesDrawnInZoom", () => {
  it("is measured once, on a box of its own", () => {
    engineReads(20);
    expect(boxesDrawnInZoom()).toBe(true);
    engineReads(10);
    expect(boxesDrawnInZoom()).toBe(false);
    const spy = standIn<{
      mock: { calls: unknown[] };
    }>(HTMLElement.prototype.getBoundingClientRect);
    const measured = spy.mock.calls.length;
    boxesDrawnInZoom();
    expect(spy.mock.calls).toHaveLength(measured);
  });
});

describe("zoomedRectScale", () => {
  it("leaves boxes alone at 100% and where the engine reports them as drawn", () => {
    engineReads(20);
    expect(zoomedRectScale(inDocument())).toBe(1);
    setWindowZoom(1.5);
    expect(zoomedRectScale(inDocument())).toBe(1);
  });

  it("scales boxes an engine reports from before the zoom", () => {
    engineReads(10);
    setWindowZoom(1.5);
    expect(zoomedRectScale(inDocument())).toBe(1.5);
    expect(
      asDrawn({ left: 100, top: 20, right: 200, bottom: 40 }, 1.5),
    ).toEqual({ left: 150, top: 30, right: 300, bottom: 60 });
  });

  it("is 1 outside the document's zoom, whatever the window's zoom", () => {
    engineReads(10);
    setWindowZoom(1.5);
    const chrome = document.createElement("div");
    document.body.append(chrome);
    expect(zoomedRectScale(chrome)).toBe(1);
    expect(rectsPerCssPx(chrome)).toBe(1);
  });
});

describe("rectsPerCssPx", () => {
  it("is the zoom where boxes are read as drawn, so a size written back isn't zoomed twice", () => {
    setWindowZoom(1.5);
    engineReads(20);
    expect(rectsPerCssPx(inDocument())).toBe(1.5);
    engineReads(10);
    expect(rectsPerCssPx(inDocument())).toBe(1);
  });
});
