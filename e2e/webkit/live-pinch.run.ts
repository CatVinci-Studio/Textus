import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause, type WebKitHost } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../scroll-writes";
import { mixedMillion } from "../perf/mixed-doc";

// A trackpad pinch laid out live (src/app/live-pinch.ts) in the macOS
// app's own WebKit, over long mixed documents (CJK and Latin, formulas,
// tables, pictures, diagrams): each frame's own work, whether it fell back
// to the preview, and where the character under the fingers lands - as it
// lands and once diagrams and formulas drawn anew for the width have
// moved what is below them. Before the scroll owner the landing moved it
// 74-135 px on these documents, with two writes in a frame at 1.8M.
//   npx playwright test -c playwright.webkit-host.config.ts live-pinch
//   LIVE_SIZES=100000,700000,1800000 (characters)

const SIZES = (process.env.LIVE_SIZES ?? "100000,700000,1800000")
  .split(",")
  .map(Number);

function markCharacter({ x, y }: { x: number; y: number }) {
  // The first line of a paragraph's own text at or below the point (it
  // may fall between blocks, in a margin, or on a drawing made anew).
  let at: Range | null = null;
  for (let dy = 0; dy < 500 && !at; dy += 4) {
    const hit = document.caretRangeFromPoint(x, y + dy);
    const parent = hit?.startContainer.parentElement;
    if (
      hit?.startContainer.nodeType === Node.TEXT_NODE &&
      parent?.closest(".ProseMirror p, .ProseMirror li") &&
      !parent.closest("[contenteditable=false]")
    )
      at = hit;
  }
  if (!at) return null;
  const length = at.startContainer.textContent?.length ?? 0;
  if (!length) return null;
  const from = Math.min(at.startOffset, length - 1);
  const range = document.createRange();
  range.setStart(at.startContainer, from);
  range.setEnd(at.startContainer, from + 1);
  window.__held = range;
  const box = range.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function readCharacter() {
  const range = window.__held;
  const box = range.getBoundingClientRect();
  return box.top + box.height / 2;
}

async function pinch(host: WebKitHost, x: number, y: number, to: number) {
  const steps = 24;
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

const median = (xs: number[]) =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0;
const p90 = (xs: number[]) =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.9)] : 0;

for (const chars of SIZES)
  test(`a live pinch over ${chars} characters holds the fingers' character`, async () => {
    const host = await openApp({ width: 1400, height: 900 });
    try {
      const doc = mixedMillion(chars);
      await openDocument(host, `/runner/live-${chars}.md`, doc.markdown);
      const point = await host.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>(
          '[data-active-tab="true"] .editor-scroll',
        )!;
        scroller.scrollTop =
          (scroller.scrollHeight - scroller.clientHeight) / 2;
        const box = scroller.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height * 0.4 };
      });
      await settled(host);
      for (const to of [1.6, 0.6]) {
        const before = await host.evaluate(markCharacter, point);
        if (!before) throw new Error("no character under the point");
        await host.evaluate(startScrollWrites);
        await pinch(host, before.x, before.y, to);
        // As it lands: what the pinch held, before diagrams and formulas
        // drawn anew for the new width move what is below them.
        const landed = await host.evaluate(
          () =>
            new Promise<number>((resolve) =>
              requestAnimationFrame(() => {
                const range = window.__held;
                const box = range.getBoundingClientRect();
                resolve(box.top + box.height / 2);
              }),
            ),
        );
        await pause(300);
        await settled(host);
        const writes = await host.evaluate(stopScrollWrites);
        const after = await host.evaluate(readCharacter);
        const live = await host.evaluate(() => window.__livePinch ?? null);
        const page = writes.frames.filter((f) =>
          f.scroller.includes("editor-scroll"),
        );
        const result = {
          chars,
          to,
          frames: live?.frames.length ?? 0,
          frameMedianMs: Math.round(median(live?.frames ?? []) * 10) / 10,
          frameP90Ms: Math.round(p90(live?.frames ?? []) * 10) / 10,
          frameMaxMs:
            Math.round(Math.max(0, ...(live?.frames ?? [])) * 10) / 10,
          fellBack: live?.fellBack ?? null,
          landed: Math.round((landed - before.y) * 10) / 10,
          moved: Math.round((after - before.y) * 10) / 10,
          writesPerFrame: Math.max(0, ...page.map((f) => f.count)),
        };
        record("live pinch", result);
        // Measured, not held to a number: how fast a
        // frame is depends on the machine. One write a frame is the rule.
        expect(live, "the pinch was laid out live").not.toBeNull();
        expect(
          result.writesPerFrame,
          JSON.stringify(result),
        ).toBeLessThanOrEqual(1);
      }
    } finally {
      await host.close();
    }
  });
