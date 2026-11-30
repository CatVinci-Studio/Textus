// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { autoTypeSize, typeColumn } from "./column-type";
import { setWindowZoom } from "../engine/zoom/tab-zoom";

/** content-base.css's container-query size, in px, as the engine works it. */
const cssSize = (width: number, zoom: number, rem: number) =>
  Math.min(
    1.125 * rem,
    Math.max(1.03125 * rem, 0.80875 * rem + (0.46875 * width) / 100 / zoom),
  );

/** One of autoTypeSize's three forms, in px. */
const px = (size: string, rem: number) => {
  const plain = /^([\d.]+)rem$/.exec(size);
  if (plain) return Number(plain[1]) * rem;
  const grown = /^calc\(([\d.]+)rem \+ ([\d.e-]+)px\)$/.exec(size)!;
  return Number(grown[1]) * rem + Number(grown[2]);
};

afterEach(() => setWindowZoom(1));

describe("the document's type by its column", () => {
  it("is the container query's size at every width, zoom and root size", () => {
    for (const rem of [16, 14, 18])
      for (const zoom of [1, 0.75, 1.331, 2])
        for (let width = 280; width <= 2000; width += 7) {
          const size = autoTypeSize(width, zoom, rem);
          expect(px(size, rem)).toBeCloseTo(cssSize(width, zoom, rem), 9);
        }
  });

  it("is a fixed size, not one that moves, wherever the clamp holds", () => {
    // A split's island, and a wide single column.
    expect(autoTypeSize(600, 1, 16)).toBe("1.03125rem");
    expect(autoTypeSize(1900, 1, 16)).toBe("1.125rem");
    expect(autoTypeSize(1000, 1, 16)).toMatch(/^calc\(/);
  });

  it("writes the column's size only when it changes", () => {
    const column = document.createElement("div");
    column.dataset.frameColumn = "";
    document.body.append(column);
    const writes: string[] = [];
    const set = column.style.setProperty.bind(column.style);
    column.style.setProperty = (name, value) => {
      writes.push(`${name}=${value}`);
      set(name, value);
    };
    const typed = typeColumn(column);
    // A divider dragged across a split's narrow widths: clamped, one write.
    for (let width = 500; width <= 700; width += 5) typed.resized(width);
    expect(writes).toEqual(["--doc-auto-size=1.03125rem"]);
    // Hidden (a tab in the back): nothing.
    typed.resized(0);
    expect(writes).toHaveLength(1);
    // Where it grows with the column, each new size once.
    typed.resized(1000);
    typed.resized(1000);
    expect(writes).toHaveLength(2);
    // The document zoomed: its size again.
    setWindowZoom(1.5);
    expect(writes).toHaveLength(3);
    typed.stop();
    column.remove();
  });

  it("is sized as the column mounts, before any observer speaks, and keeps its size hidden and shown again", () => {
    const column = document.createElement("div");
    column.style.cssText = "box-sizing: content-box; width: 1000px;";
    document.body.append(column);
    const writes: string[] = [];
    const set = column.style.setProperty.bind(column.style);
    column.style.setProperty = (name, value) => {
      writes.push(String(value));
      set(name, value);
    };
    const typed = typeColumn(column);
    // Mounted: a place scrolled back to now is read at the size it keeps.
    typed.ensure();
    expect(writes).toEqual([autoTypeSize(1000, 1, 16)]);
    // The observer's first report, the same width: nothing.
    typed.resized(1000);
    // Hidden, and shown again at the same width: nothing either.
    typed.resized(0);
    typed.ensure();
    typed.resized(1000);
    expect(writes).toHaveLength(1);
    // Zoomed, its gutter grows: sized at once by the width it leaves, not
    // again a frame later when the observer reports it.
    column.style.boxSizing = "border-box";
    column.style.paddingLeft = column.style.paddingRight = "50px";
    setWindowZoom(1.1);
    expect(writes.at(-1)).toBe(autoTypeSize(900, 1.1, 16));
    expect(writes.at(-1)).toMatch(/^calc\(/);
    typed.stop();
    column.remove();
  });
});
