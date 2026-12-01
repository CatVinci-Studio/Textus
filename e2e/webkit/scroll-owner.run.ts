import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import type { WebKitHost } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../scroll-writes";

// Whole-page changes in the macOS app's own WebKit, each held by the
// page's scroll owner (src/engine/scroll/scroll-owner.ts): the block being
// read stays where it was, and the page's scroller is written at most once
// in any frame - two writers answering one change show as two.
//   npx playwright test -c playwright.webkit-host.config.ts scroll-owner

const picture = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240"><rect width="480" height="240" fill="#8ab"/></svg>`,
).toString("base64")}`;

const paragraph = (n: number) =>
  `Paragraph ${n}: ${"the quick brown fox jumps over the lazy dog, ".repeat(3 + (n % 5))}and so on.`;

/** Pictures above, then enough text for a long, lazily drawn page. */
const markdown = [
  "# Whole-page changes",
  ...Array.from({ length: 8 }, (_, i) => [
    paragraph(i),
    `![picture ${i}](${picture})`,
  ]).flat(),
  ...Array.from({ length: 1500 }, (_, i) => paragraph(100 + i)),
].join("\n\n");

/** Scrolls past the pictures and marks the first block wholly on screen. */
function markRead() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  scroller.scrollTop = 6000;
  return new Promise<number>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const top = scroller.getBoundingClientRect().top;
        const blocks = [
          ...scroller.querySelector(".ProseMirror")!.children,
        ] as HTMLElement[];
        const read = blocks.find(
          (p) => p.tagName === "P" && p.getBoundingClientRect().top >= top,
        )!;
        // By its place among the blocks: a mark on ProseMirror's own DOM
        // would be drawn over.
        (window as unknown as { __read: number }).__read = blocks.indexOf(read);
        resolve(read.getBoundingClientRect().top - top);
      }),
    ),
  );
}

/** The character at the pane's middle, where a menu zoom holds still. */
function markMiddle() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  const box = scroller.getBoundingClientRect();
  const at = document.caretRangeFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  )!;
  const range = document.createRange();
  range.setStart(at.startContainer, at.startOffset);
  range.setEnd(at.startContainer, at.startOffset + 1);
  (window as unknown as { __held: Range }).__held = range;
  return range.getBoundingClientRect().top - box.top;
}

function middleNow() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  const range = (window as unknown as { __held: Range }).__held;
  return range.startContainer.isConnected
    ? range.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    : null;
}

function readNow() {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  const index = (window as unknown as { __read: number }).__read;
  const read = scroller.querySelector(".ProseMirror")!.children[index];
  return read
    ? read.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    : null;
}

async function held(
  host: WebKitHost,
  name: string,
  change: () => Promise<unknown>,
  middle = false,
) {
  await host.evaluate(markRead);
  await settled(host);
  const before = await host.evaluate(middle ? markMiddle : markRead);
  await settled(host);
  await host.evaluate(startScrollWrites);
  await change();
  await settled(host);
  const writes = await host.evaluate(stopScrollWrites);
  const after = await host.evaluate(middle ? middleNow : readNow);
  // The document's scroller: the tab bar and the tree keep their own.
  const page = writes.frames.filter((f) =>
    f.scroller.includes("editor-scroll"),
  );
  const most = Math.max(0, ...page.map((f) => f.count));
  const result = {
    before: Math.round(before),
    after: after === null ? null : Math.round(after),
    writesPerFrame: most,
    writers: writes.byWriter,
  };
  record(name, result);
  expect(after, JSON.stringify(result)).not.toBeNull();
  // The scroll position is a whole pixel and the zoom rounds its own
  // boxes: the held line lands within that, never a visible move (the
  // picture hold it replaced moved it 900 px).
  expect(Math.abs(after! - before), JSON.stringify(result)).toBeLessThan(1.5);
  expect(most, JSON.stringify(result)).toBeLessThanOrEqual(1);
}

const emit = (host: WebKitHost, name: string) =>
  host.evaluate(
    (name) =>
      (
        window as unknown as {
          __devEmitTauriEvent: (n: string, p?: unknown) => void;
        }
      ).__devEmitTauriEvent(name),
    name,
  );

test("a menu zoom below pictures holds the block being read", async () => {
  const host = await openApp();
  try {
    await openDocument(host, "/runner/owner.md", markdown);
    for (const step of ["menu-zoom-in", "menu-zoom-in", "menu-zoom-out"])
      await held(host, `menu zoom (${step})`, () => emit(host, step), true);
  } finally {
    await host.close();
  }
});

test("a narrower and a wider window hold the block being read", async () => {
  const host = await openApp({ width: 1300, height: 860 });
  try {
    await openDocument(host, "/runner/owner.md", markdown);
    await held(host, "window narrower", () => host.resize(820, 860));
    await held(host, "window wider", () => host.resize(1300, 860));
  } finally {
    await host.close();
  }
});
