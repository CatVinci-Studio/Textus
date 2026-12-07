import { describe, expect, it } from "vitest";
import { isZoomedSheet, zoomLengths } from "./vite.doc-zoom";

describe("zoomLengths", () => {
  it("multiplies rem and px, and leaves em, percent and hairlines", () => {
    expect(zoomLengths("0.5rem 12px 1px 2em 50%")).toBe(
      "calc(0.5rem * var(--content-zoom, 1)) calc(12px * var(--content-zoom, 1)) 1px 2em 50%",
    );
  });
  it("keeps a negative length one length", () => {
    expect(zoomLengths("-4px 0")).toBe("calc(-4px * var(--content-zoom, 1)) 0");
  });
  it("reaches inside calc and after a minus", () => {
    expect(zoomLengths("calc(100% - 1.5rem)")).toBe(
      "calc(100% - calc(1.5rem * var(--content-zoom, 1)))",
    );
  });
  it("leaves a value that already reads the zoom", () => {
    const value = "calc(1rem * var(--content-zoom, 1))";
    expect(zoomLengths(value)).toBe(value);
  });
});

describe("isZoomedSheet", () => {
  it("is the document's content, not the interface or the column", () => {
    expect(isZoomedSheet("/a/src/ui/theme/content-base.css")).toBe(true);
    expect(isZoomedSheet("/a/src/editor/editor-lists-tables.css")).toBe(true);
    expect(isZoomedSheet("/a/src/shell/editor-column.css")).toBe(false);
    expect(isZoomedSheet("/a/src/ui/controls/ContextMenu.css")).toBe(false);
  });
});
