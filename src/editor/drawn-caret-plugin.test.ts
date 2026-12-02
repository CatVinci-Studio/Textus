// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeViews, openView } from "./editor-view-kit";
import { standIn } from "../utils/stand-in";

// How the engine reports boxes inside the document's zoom (zoomed-rects.ts):
// 1 as drawn, else the zoom they are to be scaled by.
const engine = vi.hoisted(() => ({ scale: 1 }));
vi.mock("../engine/zoom/zoomed-rects", async (real) => ({
  ...(await real<object>()),
  zoomedRectScale: () => engine.scale,
}));

afterEach(closeViews);

// jsdom draws nothing: a caret has a box all the same.
const box = () => DOMRect.fromRect({ x: 0, y: 0, width: 1, height: 16 });
Range.prototype.getClientRects = function () {
  return standIn<DOMRectList>([box()]);
};
Range.prototype.getBoundingClientRect = box;
const frame = () => new Promise((resolve) => setTimeout(resolve, 40));

describe("the drawn caret", () => {
  it("leaves both editors' styles alone as the focus moves between them", async () => {
    const [a, b] = await Promise.all([openView("one"), openView("two")]);
    let focused = a;
    for (const t of [a, b])
      vi.spyOn(t.view, "hasFocus").mockImplementation(() => focused === t);
    const roots = [a, b].map((t) => t.view.dom.parentElement!);
    a.view.dom.dispatchEvent(new Event("focus"));
    b.view.dom.dispatchEvent(new Event("blur"));
    await frame();
    const changes: string[] = [];
    const watch = new MutationObserver((records) =>
      records.forEach((r) => changes.push(r.attributeName ?? "")),
    );
    for (const root of roots)
      watch.observe(root, { attributes: true, attributeFilter: ["class"] });
    // A click in the other island, and back, twice.
    for (const next of [b, a, b, a]) {
      const was = focused;
      focused = next;
      was.view.dom.dispatchEvent(new Event("blur"));
      next.view.dom.dispatchEvent(new Event("focus"));
      await frame();
    }
    // A selection made and let go.
    a.select(1, 3);
    await frame();
    a.select(2);
    await frame();
    watch.takeRecords().forEach((r) => changes.push(r.attributeName ?? ""));
    watch.disconnect();
    expect(changes).toEqual([]);
    // The system's caret stays hidden in both, the drawn one standing in.
    for (const root of roots)
      expect(root.classList.contains("drawn-caret-on")).toBe(true);
  });

  it("stands where the editor's selection is, not where the web view paints its caret, but for a composition", async () => {
    const t = await openView("one two");
    vi.spyOn(t.view, "hasFocus").mockReturnValue(true);
    // The web view's caret painted away from the text (after an AI
    // suggestion's ghost, or at its place before the text moved).
    const painted = DOMRect.fromRect({ x: 300, y: 0, width: 1, height: 16 });
    Range.prototype.getClientRects = () => standIn<DOMRectList>([painted]);
    vi.spyOn(t.view, "coordsAtPos").mockReturnValue({
      left: 40,
      right: 40,
      top: 0,
      bottom: 16,
    });
    t.select(3);
    t.view.dom.dispatchEvent(new Event("focus"));
    await frame();
    const caret =
      t.view.dom.parentElement!.querySelector<HTMLElement>(".drawn-caret")!;
    const x = () =>
      Number(/translate\(([-\d.]+)px/.exec(caret.style.transform)![1]);
    const byEditor = x();
    // Composing, it follows the browser's caret, the input method's.
    Object.defineProperty(t.view, "composing", { value: true });
    t.view.dom.dispatchEvent(new Event("compositionupdate"));
    await frame();
    expect(x() - byEditor).toBeCloseTo(260, 0);
    Range.prototype.getClientRects = function () {
      return standIn<DOMRectList>([box()]);
    };
  });

  it("stands after the text being composed when the browser's caret is before it", async () => {
    const t = await openView("one two");
    vi.spyOn(t.view, "hasFocus").mockReturnValue(true);
    // Each place in the text 10px on from the one before.
    Range.prototype.getClientRects = function (this: Range) {
      const x = this.startOffset * 10;
      return standIn<DOMRectList>([
        DOMRect.fromRect({ x, y: 0, width: 1, height: 16 }),
      ]);
    };
    t.select(5);
    t.view.dom.dispatchEvent(new Event("focus"));
    Object.defineProperty(t.view, "composing", { value: true });
    // "two" being typed, the browser's caret before its "t" (WebKitGTK
    // with fcitx5-rime).
    const text = t.view.dom.querySelector("p")!.firstChild!;
    getSelection()!.collapse(text, 4);
    t.view.dom.dispatchEvent(
      new CompositionEvent("compositionupdate", { data: "two" }),
    );
    await frame();
    const caret =
      t.view.dom.parentElement!.querySelector<HTMLElement>(".drawn-caret")!;
    const x = Number(/translate\(([-\d.]+)px/.exec(caret.style.transform)![1]);
    const root = t.view.dom.parentElement!.getBoundingClientRect().x;
    expect(x + root).toBeCloseTo(70, 0);
    Range.prototype.getClientRects = function () {
      return standIn<DOMRectList>([box()]);
    };
  });

  it("stands at the end of the line above at a soft wrap when the browser's caret is there", async () => {
    const t = await openView("one two");
    vi.spyOn(t.view, "hasFocus").mockReturnValue(true);
    t.select(4);
    // The end of the first line, where End or a click past it left it.
    const end = DOMRect.fromRect({ x: 300, y: 0, width: 1, height: 16 });
    Range.prototype.getClientRects = () => standIn<DOMRectList>([end]);
    // The editor's own place: the start of the next line.
    vi.spyOn(t.view, "coordsAtPos").mockReturnValue({
      left: 0,
      right: 0,
      top: 16,
      bottom: 32,
    });
    vi.spyOn(t.view, "posAtDOM").mockReturnValue(4);
    t.view.dom.dispatchEvent(new Event("focus"));
    await frame();
    const caret =
      t.view.dom.parentElement!.querySelector<HTMLElement>(".drawn-caret")!;
    const [x, y] = /translate\(([-\d.]+)px, ([-\d.]+)px/
      .exec(caret.style.transform)!
      .slice(1)
      .map(Number);
    expect(x).toBeGreaterThan(200);
    expect(y).toBeLessThan(16);
    Range.prototype.getClientRects = function () {
      return standIn<DOMRectList>([box()]);
    };
  });

  it("is placed by the box as drawn where the engine reports one laid out inside the zoom", async () => {
    const t = await openView("one two");
    vi.spyOn(t.view, "hasFocus").mockReturnValue(true);
    vi.spyOn(t.view, "coordsAtPos").mockReturnValue({
      left: 40,
      right: 40,
      top: 0,
      bottom: 16,
    });
    const caret = () =>
      t.view.dom.parentElement!.querySelector<HTMLElement>(".drawn-caret")!;
    const x = () =>
      Number(/translate\(([-\d.]+)px/.exec(caret().style.transform)![1]);
    t.select(3);
    t.view.dom.dispatchEvent(new Event("focus"));
    await frame();
    const drawnByEngine = x();
    // An older WebKit: the same place reported before the zoom of 2.
    engine.scale = 2;
    try {
      t.view.dom.dispatchEvent(new Event("focus"));
      await frame();
      expect(x()).toBeCloseTo(drawnByEngine * 2, 0);
    } finally {
      engine.scale = 1;
    }
  });
});
