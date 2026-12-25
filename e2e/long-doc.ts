import type { Page } from "@playwright/test";

// The long document the heavy-views flows read, and the step they read it
// upward by; shared with their stopwatch twin in bench/frames/.

/** A document past the size where its blocks out of sight are
 *  placeholders: sections of long paragraphs, inline formulas in every
 *  third, a display formula every tenth, a diagram every 250th. */
export const longDoc = (end: string) =>
  [
    ...Array.from({ length: 1700 }, (_, i) =>
      [
        i % 100 === 0 ? `## 第 ${i / 100} 节` : "",
        `第 ${i} 段 ${"长文写作".repeat(20)}` +
          (i % 3 === 0 ? ` 其中 $x_{${i}}^2$ 与 $\\frac{1}{n}$ 并列` : ""),
        i % 10 === 0 ? `$$\n\\frac{a_{${i}}}{b} + \\sqrt{c}\n$$` : "",
        i % 250 === 0
          ? `\`\`\`mermaid\ngraph LR\n  A${i} --> B${i}\n\`\`\``
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
    end,
  ].join("\n\n");

/** A paragraph drawn above the screen that scrolling up by `by` brings
 *  onto it, found again by its words a few frames on: how far it moved
 *  besides, as blocks around it were drawn. */
export const jumpWhile = (page: Page, by: number) =>
  page.evaluate(async (by) => {
    const scroller = document.querySelector(
      '[data-active-tab="true"] .editor-scroll',
    )!;
    const box = scroller.getBoundingClientRect();
    const y = box.top + box.height * 0.75 - by;
    const paragraphs = () => [...scroller.querySelectorAll(".ProseMirror > p")];
    const at = paragraphs().find((p) => {
      const r = p.getBoundingClientRect();
      return r.top <= y && r.bottom >= y;
    });
    const words = at?.textContent!.slice(0, 8);
    const before = at?.getBoundingClientRect().top ?? 0;
    // By what it really scrolled: the position is whole pixels.
    const from = scroller.scrollTop;
    scroller.scrollTop -= by;
    const scrolled = from - scroller.scrollTop;
    for (let i = 0; i < 10; i++)
      await new Promise((done) => requestAnimationFrame(done));
    // As the last frame was painted: a picture's new height is held after
    // the frame's callbacks, before its paint.
    await new Promise((done) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = done;
      port2.postMessage(null);
    });
    if (!words) return null;
    const again = paragraphs().find((p) => p.textContent!.startsWith(words));
    return again
      ? again.getBoundingClientRect().top - (before + scrolled)
      : null;
  }, by);
