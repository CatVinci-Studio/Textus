import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import type { WebKitHost } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../scroll-writes";

// The caret followed as text is typed, in the macOS app's own WebKit:
// the page goes as far as the caret's line was out of sight (one glide of
// the scroll owner, src/engine/scroll/scroll-owner.ts), and typewriter mode
// puts it at the middle - not five times as far, as a glide whose target
// was measured once and added again each frame did.
//   npx playwright test -c playwright.webkit-host.config.ts caret-follow

const markdown = [
  "# Caret followed",
  ...Array.from({ length: 300 }, (_, i) => `Line ${i} of the page.`),
].join("\n\n");

/** Puts the caret at the end of the first paragraph cut by the bottom
 *  edge, and types a character there as the keyboard would. Returns how
 *  far its line was below the edge. */
function typeBelowTheEdge() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  const editor = scroller.querySelector<HTMLElement>(".ProseMirror")!;
  const bottom = scroller.getBoundingClientRect().bottom;
  // Wholly below it: a line's height out of sight.
  const p = [...editor.querySelectorAll("p")].find(
    (el) => el.getBoundingClientRect().top >= bottom,
  )!;
  editor.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(p);
  range.collapse(false);
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(range);
  window.__typed = p;
  const below = p.getBoundingClientRect().bottom - bottom;
  document.execCommand("insertText", false, "x");
  return below;
}

/** Where the typed line is now: its bottom against the page's bottom, and
 *  its middle against the page's middle. */
function typedLine() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  const box = scroller.getBoundingClientRect();
  const p = window.__typed.getBoundingClientRect();
  return {
    fromBottom: box.bottom - p.bottom,
    fromMiddle: (p.top + p.bottom) / 2 - (box.top + box.height / 2),
  };
}

async function typed(host: WebKitHost) {
  await host.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>(
      '[data-active-tab="true"] .editor-scroll',
    )!;
    scroller.scrollTop = 2000;
  });
  await settled(host);
  await host.evaluate(startScrollWrites);
  const below = await host.evaluate(typeBelowTheEdge);
  await settled(host);
  const writes = await host.evaluate(stopScrollWrites);
  const line = await host.evaluate(typedLine);
  const page = writes.frames.filter((f) =>
    f.scroller.includes("editor-scroll"),
  );
  return {
    below: Math.round(below),
    fromBottom: Math.round(line.fromBottom),
    fromMiddle: Math.round(line.fromMiddle),
    writesPerFrame: Math.max(0, ...page.map((f) => f.count)),
  };
}

test("typing below the page's edge brings the line just into sight", async () => {
  const host = await openApp();
  try {
    await openDocument(host, "/runner/caret.md", markdown);
    const result = await typed(host);
    record("caret followed", result);
    // In sight, a few px clear of the edge - not lines above it.
    expect(result.fromBottom, JSON.stringify(result)).toBeGreaterThanOrEqual(0);
    expect(result.fromBottom, JSON.stringify(result)).toBeLessThan(20);
    expect(result.writesPerFrame, JSON.stringify(result)).toBeLessThanOrEqual(
      1,
    );
  } finally {
    await host.close();
  }
});

test("typewriter mode puts the typed line at the middle", async () => {
  const host = await openApp({ settings: { typewriterMode: true } });
  try {
    await openDocument(host, "/runner/caret.md", markdown);
    const result = await typed(host);
    record("typewriter", result);
    expect(Math.abs(result.fromMiddle), JSON.stringify(result)).toBeLessThan(
      20,
    );
    expect(result.writesPerFrame, JSON.stringify(result)).toBeLessThanOrEqual(
      1,
    );
  } finally {
    await host.close();
  }
});
