// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { typeColumn } from "./column-type";
import { setWindowZoom } from "../engine/zoom/tab-zoom";

afterEach(() => setWindowZoom(1));

describe("the document's type by its column", () => {
  // One formula, the stylesheet's: the script only measures.
  it("leaves the size's formula to the stylesheet", () => {
    const script = readFileSync(join(__dirname, "column-type.ts"), "utf8");
    expect(script).not.toMatch(/clamp|rem\b|0\.80875|holdColumnShare/);
    const css = readFileSync(
      join(__dirname, "../theme/content-base.css"),
      "utf8",
    );
    expect(css).toMatch(/var\(--doc-col-w, 0px\) \* 0\.0046875/);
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
    // A divider dragged: each width once, and only the width.
    for (const width of [500, 500.2, 505]) typed.resized(width);
    expect(writes).toEqual(["--doc-col-w=500px", "--doc-col-w=505px"]);
    // Hidden (a tab in the back): nothing.
    typed.resized(0);
    expect(writes).toHaveLength(2);
    // The document zoomed, its width the same: nothing to write.
    setWindowZoom(1.5);
    expect(writes).toHaveLength(2);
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
    expect(writes).toEqual(["1000px"]);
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
    expect(writes.at(-1)).toBe("900px");
    typed.stop();
    column.remove();
  });
});
