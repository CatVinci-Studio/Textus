import { expect, test } from "@playwright/test";
import { openApp, pasteMarkdown, settled } from "./helpers";

// When a note's card needs room beside a text column that has none, the
// column narrows (useMarginRoom) and the text rewraps above the reader.

const doc = Array.from(
  { length: 300 },
  (_, i) => `Para ${i} ${"words to wrap ".repeat(10 + (i % 7) * 6)}`,
).join("\n\n");

// Known broken: the narrowing writes the column's width with no hold, and
// the paragraph read jumps thousands of pixels down. Its fix is the scroll
// owner of the 1.4.10 rebuild (a width change asked of the viewport, which
// keeps the reading anchor); remove test.fail with it.
test.fail(
  "a card that narrows the column for its room keeps the paragraph read where it was",
  async ({ page }) => {
    await page.setViewportSize({ width: 950, height: 760 });
    await openApp(page, { settings: { menuBarShown: false, language: "en" } });
    await pasteMarkdown(page, doc);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    const scroller = page.locator(".editor-scroll").first();
    await scroller.evaluate((s) => s.scrollTo(0, s.scrollHeight / 2));
    await settled(page);
    // A note on the first paragraph under the screen's top (the writer's
    // own, set as the notes plugin sets them).
    const read = await page.evaluate(() => {
      const box = document
        .querySelector(".editor-scroll")!
        .getBoundingClientRect();
      const p = [...document.querySelectorAll(".ProseMirror > p")].find(
        (p) => p.getBoundingClientRect().top > box.top + 100,
      )!;
      const view = (
        window as unknown as {
          __pmView: {
            posAtDOM(n: Node, o: number): number;
            state: {
              tr: { setMeta(k: string, v: unknown): unknown };
            };
            dispatch(tr: unknown): void;
          };
        }
      ).__pmView;
      const pos = view.posAtDOM(p, 0);
      const note = { id: "n1", from: pos + 1, to: pos + 8, comment: "Hi" };
      view.dispatch(
        view.state.tr.setMeta("review-notes$", {
          type: "set",
          notes: [{ ...note, num: 1, by: "me" }],
        }),
      );
      // Its place among the editor's blocks: drawn or a placeholder, it
      // keeps it.
      return {
        index: [...p.parentElement!.children].indexOf(p),
        top: p.getBoundingClientRect().top,
      };
    });
    await expect(page.locator(".review-note")).toHaveCount(1);
    await settled(page);
    // The column did narrow: the case this is about.
    await expect(page.locator(".editor-content").first()).not.toHaveAttribute(
      "style",
      /^$/,
    );
    const top = await page.evaluate(
      (index) =>
        document
          .querySelector(".ProseMirror")!
          .children[index].getBoundingClientRect().top,
      read.index,
    );
    expect(Math.abs(top - read.top)).toBeLessThan(2);
  },
);
