import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause, type WebKitHost } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../scroll-writes";

// Source and Preview zoomed with the fingers over the preview, in the
// macOS app's own WebKit: the character under them stays there, and the
// source follows the preview - not the other way round because the source
// was the side scrolled last (src/editor/modes/SplitView.tsx).
//   npx playwright test -c playwright.webkit-host.config.ts split-zoom

const paragraph = (n: number) =>
  `Paragraph ${n}: the quick brown fox jumps over the lazy dog, and the reader keeps a finger on one word while the page grows around it.`;

const markdown = [
  "# Split zoom",
  ...Array.from({ length: 300 }, (_, i) => paragraph(i)),
].join("\n\n");

const emit = (host: WebKitHost, name: string) =>
  host.evaluate((name) => window.__devEmitTauriEvent(name), name);

/** Where the source pane is, to scroll it as a reader would. */
function sourceBox() {
  const box = document
    .querySelector('[data-active-tab="true"] .split-source .cm-scroller')!
    .getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** The character at the preview's middle, marked. */
function markInPreview() {
  return new Promise<{ x: number; y: number; text: string } | null>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const preview = document.querySelector<HTMLElement>(
          '[data-active-tab="true"] .split-preview',
        )!;
        const box = preview.getBoundingClientRect();
        // A character under the point, from 40% down the pane's middle on:
        // past a line's end (right of a paragraph's last line) there is
        // none, so the next line down.
        let range: Range | null = null;
        for (let dy = 0; !range && dy < 200; dy += 4) {
          const x = box.left + box.width / 2;
          const y = box.top + box.height * 0.4 + dy;
          const at = document.caretRangeFromPoint(x, y);
          const length = at?.startContainer.textContent?.length ?? 0;
          if (!at || at.startOffset >= length) continue;
          const char = document.createRange();
          char.setStart(at.startContainer, at.startOffset);
          char.setEnd(at.startContainer, at.startOffset + 1);
          const rect = char.getBoundingClientRect();
          if (rect.top <= y && rect.bottom >= y) range = char;
        }
        if (!range) return resolve(null);
        window.__held = range;
        const char = range.getBoundingClientRect();
        resolve({
          text: range.toString(),
          x: char.left + char.width / 2,
          y: char.top + char.height / 2,
        });
      }),
    ),
  );
}

function heldNow() {
  const box = window.__held.getBoundingClientRect();
  return box.top + box.height / 2;
}

async function pinchAt(host: WebKitHost, x: number, y: number, to: number) {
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

test("a pinch over the preview keeps its character under the fingers", async () => {
  const host = await openApp({ width: 1400, height: 860 });
  try {
    await openDocument(host, "/runner/split.md", markdown);
    await emit(host, "menu-toggle-split-view");
    const end = Date.now() + 60_000;
    while (
      !(await host.evaluate(
        () =>
          !!document.querySelector(
            '[data-active-tab="true"] .split-preview .ProseMirror',
          ) &&
          !!document.querySelector('[data-active-tab="true"] .cm-scroller'),
      ))
    ) {
      if (Date.now() > end) throw new Error("no split view");
      await pause(100);
    }
    await settled(host);
    // The source scrolled last, by the reader's own wheel: it led.
    const src = await host.evaluate(sourceBox);
    await host.wheel({ ...src, dy: 40, phase: "began" });
    for (let i = 0; i < 30; i++)
      await host.wheel({ ...src, dy: 80, phase: "changed" });
    await host.wheel({ ...src, dy: 0, phase: "ended" });
    await settled(host);
    const before = await host.evaluate(markInPreview);
    if (!before) throw new Error("no character in the preview");
    await settled(host);
    const at = await host.evaluate(heldNow);
    await host.evaluate(startScrollWrites);
    await pinchAt(host, before.x, at, 1.3);
    await pause(300);
    await settled(host);
    const writes = await host.evaluate(stopScrollWrites);
    const after = await host.evaluate(heldNow);
    const preview = writes.frames.filter((f) =>
      f.scroller.includes("split-preview"),
    );
    const result = {
      character: before.text,
      before: Math.round(at),
      after: Math.round(after),
      moved: Math.round(after - at),
      previewWritesPerFrame: Math.max(0, ...preview.map((f) => f.count)),
      writers: writes.byWriter,
    };
    record("split zoom over the preview", result);
    expect(Math.abs(result.moved), JSON.stringify(result)).toBeLessThanOrEqual(
      3,
    );
    // Held once a frame: the source following never writes it back.
    expect(result.previewWritesPerFrame, JSON.stringify(result)).toBe(1);
  } finally {
    await host.close();
  }
});
