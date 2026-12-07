// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { currentHeading } from "./outline-current";
import { standIn } from "../../platform/utils/stand-in";

/** A tab's editor as tabElement finds it, its headings placed by `tops`. */
function editor(tops: (number | null)[]) {
  document.body.innerHTML = "";
  const pane = document.createElement("div");
  pane.className = "main-pane";
  const tab = document.createElement("div");
  tab.dataset.tabId = "tab-1";
  const scroller = document.createElement("div");
  scroller.className = "editor-scroll";
  const content = document.createElement("div");
  content.className = "editor-content";
  const root = document.createElement("div");
  root.className = "ProseMirror";
  scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  content.append(root);
  scroller.append(content);
  tab.append(scroller);
  pane.append(tab);
  document.body.append(pane);
  tops.forEach((top, i) => {
    const h = document.createElement("h2");
    h.textContent = `Heading ${i}`;
    // null: folded away, no place on screen.
    h.getClientRects = () => standIn<DOMRectList>(top === null ? [] : [{}]);
    h.getBoundingClientRect = () => ({ top: top ?? 0 }) as DOMRect;
    root.append(h);
  });
}

describe("the section being read", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("is the last heading above the reading line", () => {
    editor([-200, 10, 300]);
    expect(currentHeading("tab-1")).toBe(1);
  });

  it("is -1 above the first heading", () => {
    editor([200, 300]);
    expect(currentHeading("tab-1")).toBe(-1);
  });

  it("skips a heading folded out of sight", () => {
    editor([-200, null, 10]);
    expect(currentHeading("tab-1")).toBe(2);
  });

  it("is the same as reading every heading, with folds anywhere", () => {
    for (let seed = 1; seed < 200; seed++) {
      let n = seed;
      const next = () => (n = (n * 16807) % 2147483647);
      const tops = Array.from({ length: 1 + (seed % 40) }, (_, i) =>
        next() % 4 === 0 ? null : i * 50 - 600,
      );
      editor(tops);
      const shown = tops.flatMap((top, i) =>
        top !== null && top <= 80 ? [i] : [],
      );
      expect(currentHeading("tab-1")).toBe(shown.at(-1) ?? -1);
    }
  });

  it("reads a few of 3,000 headings' places, not each", () => {
    editor(Array.from({ length: 3000 }, (_, i) => i * 40 - 100_000));
    let read = 0;
    for (const h of document.querySelectorAll("h2")) {
      const rect = h.getBoundingClientRect;
      h.getBoundingClientRect = () => (read++, rect());
    }
    expect(currentHeading("tab-1")).toBe(2502);
    expect(read).toBeLessThan(40);
  });

  it("is -1 when the tab has no editor", () => {
    document.body.innerHTML = "";

    expect(currentHeading("tab-1")).toBe(-1);
  });
});
