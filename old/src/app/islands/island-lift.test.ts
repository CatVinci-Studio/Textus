// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../../engine/frame/frame-store", () => ({
  frameLayout: () => ({
    islands: [
      {
        paneId: "p",
        row: { x: 0, y: 0, w: 300, h: 30 },
        sheet: { x: 0, y: 30, w: 300, h: 400 },
      },
    ],
  }),
}));
const { liftIsland } = await import("./island-lift");

afterEach(() => {
  document.body.innerHTML = "";
});

it("a lifted island's copy shows its documents where they are scrolled to, unclipped", () => {
  document.body.innerHTML = `
    <div class="app-shell">
      <section class="island" data-pane-id="p" style="clip-path: inset(0px 200px 0px 0px)">
        <div class="editor-scroll"><div class="ProseMirror">text</div></div>
      </section>
    </div>`;
  const scroller = document.querySelector<HTMLElement>(".editor-scroll")!;
  scroller.scrollTop = 1200;
  scroller.scrollLeft = 30;
  const lift = liftIsland("p", 0, 0);
  const copy = document.querySelector<HTMLElement>(".island-lift section")!;
  // Cut as the window's clock had it mid-slide, it showed only part.
  expect(copy.style.clipPath).toBe("");
  const scrolled = copy.querySelector<HTMLElement>(".editor-scroll")!;
  // A copy starts at the top: it showed the document's first lines.
  expect([scrolled.scrollTop, scrolled.scrollLeft]).toEqual([1200, 30]);
  lift.remove();
});
