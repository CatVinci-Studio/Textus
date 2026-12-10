import { describe, expect, it } from "vitest";
import { drawingFor, keepDrawing, lastDrawing } from "./drawn-diagrams";
import { RENDERS_BYTES } from "./render-cache";
import { releaseIdleMemory } from "../platform/utils/memory-idle";
import type { Drawn } from "./mermaid-blocks";

const drawn = (style: string, id: number): Drawn => ({
  svg: `<svg>${id}</svg>`,
  engine: "mermaid",
  style,
  id,
});

describe("drawings shared by every editor", () => {
  it("finds a drawing by its source and what it was drawn for", () => {
    const narrow = drawn("400|serif", 1);
    const wide = drawn("800|serif", 2);
    keepDrawing("graph A", narrow);
    keepDrawing("graph A", wide);
    expect(drawingFor("graph A", ["400|serif"])).toBe(narrow);
    expect(drawingFor("graph A", ["600|serif", "800|serif"])).toBe(wide);
    expect(drawingFor("graph A", ["600|serif"])).toBeUndefined();
    expect(lastDrawing("graph A")).toBe(wide);
  });

  it("lets the stalest go past its bytes", () => {
    keepDrawing("first", drawn("s", 0));
    // Each drawing is weighed once: nine at a tenth of what is kept leave
    // the first in, ten more push it out.
    const big = "x".repeat(RENDERS_BYTES / 20);
    for (let i = 1; i <= 9; i++)
      keepDrawing(`g${i}`, { ...drawn("s", i), svg: big });
    expect(lastDrawing("first")?.id).toBe(0);
    for (let i = 10; i <= 20; i++)
      keepDrawing(`g${i}`, { ...drawn("s", i), svg: big });
    expect(lastDrawing("first")).toBeUndefined();
    expect(drawingFor("first", ["s"])).toBeUndefined();
    expect(lastDrawing("g20")?.id).toBe(20);
  });

  it("are let go when the window gives memory back", () => {
    keepDrawing("graph B", drawn("s", 1));
    releaseIdleMemory();
    expect(lastDrawing("graph B")).toBeUndefined();
    expect(drawingFor("graph B", ["s"])).toBeUndefined();
  });
});
