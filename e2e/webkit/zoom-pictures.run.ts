import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause, type WebKitHost } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../scroll-writes";

// A trackpad pinch below pictures, in the macOS app's own WebKit: the
// character under the fingers has to stay under them once the pinch lands.
// WKWebView reports each picture's box grown by the zoom to
// ResizeObserver, which Playwright's engines don't: the picture hold took
// that growth for a load and scrolled the page by it again, after the zoom
// had held the text (fixed in 30ed853bf). Run against a build with
// 59349742f's scroll-hold.ts (docs/dev/testing.md) it fails.
//   npx playwright test -c playwright.webkit-host.config.ts zoom-pictures

const PICTURES = 6;
/** How far the character may land from where the fingers held it (px):
 *  rounding to whole pixels at each step and the landing. */
const TOLERANCE = 3;

const picture = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240"><rect width="480" height="240" fill="#8ab"/></svg>`,
).toString("base64")}`;

const paragraph = (n: number) =>
  `Paragraph ${n}: the quick brown fox jumps over the lazy dog, and the reader keeps a finger on one word while the page grows around it.`;

const markdown = [
  "# Pictures above the fold",
  ...Array.from({ length: PICTURES }, (_, i) => [
    paragraph(i),
    `![picture ${i}](${picture})`,
  ]).flat(),
  ...Array.from({ length: 80 }, (_, i) => paragraph(100 + i)),
].join("\n\n");

/** The character at viewport (x, y), kept on the window to read again:
 *  its middle, where the fingers then pinch. */
function markCharacter({ x, y }: { x: number; y: number }) {
  const at = document.caretRangeFromPoint(x, y);
  if (!at) return null;
  const range = document.createRange();
  range.setStart(at.startContainer, at.startOffset);
  range.setEnd(at.startContainer, at.startOffset + 1);
  (window as unknown as { __held: Range }).__held = range;
  const box = range.getBoundingClientRect();
  return {
    text: range.toString(),
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
  };
}

function readCharacter() {
  const range = (window as unknown as { __held: Range }).__held;
  const box = range.getBoundingClientRect();
  return {
    text: range.toString(),
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
  };
}

async function pinchAt(host: WebKitHost, x: number, y: number, to: number) {
  // A trackpad's steps: magnification is each event's own change.
  const steps = 12;
  const step = Math.pow(to, 1 / steps);
  await host.pinch({ x, y, magnification: 0, phase: "began" });
  let scale = 1;
  for (let i = 0; i < steps; i++) {
    const next = scale * step;
    await host.pinch({ x, y, magnification: next - scale, phase: "changed" });
    scale = next;
    await pause(16);
  }
  await host.pinch({ x, y, magnification: 0, phase: "ended" });
}

test("a pinch below pictures lands with the character under the fingers", async () => {
  const host = await openApp();
  try {
    await openDocument(host, "/runner/pictures.md", markdown);
    // Every picture loaded, then the page scrolled past all of them.
    const scrolled = await host.evaluate(async () => {
      const scroller = document.querySelector<HTMLElement>(
        '[data-active-tab="true"] .editor-scroll',
      )!;
      const images = Array.from(
        scroller.querySelectorAll<HTMLImageElement>('img[src^="data:"]'),
      );
      await Promise.all(images.map((img) => img.decode().catch(() => {})));
      const last = images[images.length - 1].getBoundingClientRect();
      scroller.scrollTop +=
        last.bottom - scroller.getBoundingClientRect().top + 200;
      const box = scroller.getBoundingClientRect();
      return {
        images: images.length,
        x: box.left + box.width / 2,
        y: box.top + box.height * 0.4,
      };
    });
    await settled(host);
    const before = await host.evaluate(markCharacter, scrolled);
    if (!before) throw new Error("no character under the point");
    await host.evaluate(startScrollWrites);
    await pinchAt(host, before.x, before.y, 1.5);
    await pause(300);
    await settled(host);
    const writes = await host.evaluate(stopScrollWrites);
    const after = await host.evaluate(readCharacter);
    const moved = Math.round(after.y - before.y);
    const result = {
      pictures: scrolled.images,
      character: before.text,
      before: Math.round(before.y),
      after: Math.round(after.y),
      moved,
      // Not a check yet: today a landing writes the page more than once.
      writesPerFrame: writes.maxPerFrame,
      writers: writes.byWriter,
      zoom: await host.evaluate(() =>
        getComputedStyle(
          document.querySelector('[data-active-tab="true"] .milkdown')!,
        ).getPropertyValue("zoom"),
      ),
    };
    record("zoom below pictures", result);
    expect(Math.abs(moved), JSON.stringify(result)).toBeLessThanOrEqual(
      TOLERANCE,
    );
  } finally {
    await host.close();
  }
});
