// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeViews, openView } from "./editor-view-kit";
import { standIn } from "../utils/stand-in";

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
});
