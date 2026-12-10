// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { foldedMargin, slotOf } from "./lazy-blocks-drawer";
import { standIn } from "../../platform/utils/stand-in";

/** `el` drawn from `top` to `bottom`. */
function place(el: Element, top: number, bottom: number) {
  const rect = { top, bottom, height: bottom - top, left: 0, right: 100 };
  el.getBoundingClientRect = () => rect as DOMRect;
  el.getClientRects = () => standIn<DOMRectList>([rect]);
}

afterEach(() => document.body.replaceChildren());

describe("a released block's room", () => {
  // A list whose last item's margin folds through it, a paragraph below it
  // and one more: margins 16 (the item's), 8/8 (the block), 12 (the next).
  function page() {
    document.body.innerHTML = `<div>
      <ul style="margin: 0"><li style="margin: 0 0 16px">a</li></ul>
      <p id="el" style="margin: 8px 0">b</p>
      <p id="next" style="margin: 12px 0 0">c</p>
    </div>`;
    const [ul, el, next] = Array.from(
      document.body.firstElementChild!.children,
    );
    place(ul!, 0, 100);
    place(ul!.firstElementChild!, 0, 100);
    place(el!, 116, 200);
    place(next!, 212, 260);
    return { ul: ul!, el: el!, next: next! };
  }

  it("reads a margin folded through a block's last child as the block's", () => {
    const { ul } = page();
    expect(foldedMargin(ul, "bottom")).toBe(16);
    expect(foldedMargin(ul, "top")).toBe(0);
  });

  it("is what keeps the block below where it was, its margins folded as drawn", () => {
    const { el } = page();
    // The list's 16 px stays above the placeholder and the next block's
    // 12 px below it: 212 - 12 - (100 + 16).
    expect(slotOf(el, el.getBoundingClientRect())).toBe(84);
  });
});
