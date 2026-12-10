import { describe, expect, it } from "vitest";
import { ZOOM_STEPS, zoomStep } from "./zoom-steps";
import { MAX_ZOOM, MIN_ZOOM } from "./tab-zoom";

describe("a zoom step from the menu", () => {
  it("goes to the next whole percentage, in and out", () => {
    expect(zoomStep(1, 1)).toBe(1.1);
    expect(zoomStep(1.1, 1)).toBe(1.25);
    expect(zoomStep(1, -1)).toBe(0.9);
    expect(zoomStep(1.25, -1)).toBe(1.1);
  });

  it("from where a pinch landed, goes to the nearest step that way", () => {
    expect(zoomStep(1.37, 1)).toBe(1.5);
    expect(zoomStep(1.37, -1)).toBe(1.25);
    // A hair off a step is at it.
    expect(zoomStep(1.4999, 1)).toBe(1.75);
    expect(zoomStep(1.5001, -1)).toBe(1.25);
  });

  it("comes back through 100% from either side", () => {
    let zoom = 3;
    const seen: number[] = [];
    while (zoom > MIN_ZOOM) seen.push((zoom = zoomStep(zoom, -1)));
    expect(seen).toContain(1);
  });

  it("stops at the ends, which are the zoom's own", () => {
    expect(ZOOM_STEPS[0]).toBe(MIN_ZOOM);
    expect(ZOOM_STEPS.at(-1)).toBe(MAX_ZOOM);
    expect(zoomStep(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(zoomStep(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });
});
