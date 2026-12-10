import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// The cards come in from past the page's right edge: with the page able to
// scroll sideways, that entrance gave it a scrollbar for a moment, the page
// narrowed, the column was narrowed for the cards and placed again, and the
// text jumped as the scrollbar went (WebKit with visible scroll bars).
// Caught: that jump, each time a margin card came in (#863).
const css = readFileSync(
  new URL("../../src/panels/ai/margin/margin-cards.css", import.meta.url),
  "utf8",
);

it("a page showing margin cards never scrolls sideways", () => {
  const at = css.indexOf(".editor-scroll.review-notes-on {");
  expect(css.slice(at, css.indexOf("}", at))).toMatch(/overflow-x:\s*hidden/);
});
