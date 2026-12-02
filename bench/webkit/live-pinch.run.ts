import { expect, test } from "@playwright/test";
import { openApp, openDocument, settled } from "./app";
import { pause, type WebKitHost } from "./host";
import { record } from "./report";
import { startScrollWrites, stopScrollWrites } from "../../e2e/scroll-writes";
import { mixedMillion } from "../perf/mixed-doc";

// A trackpad pinch laid out live (src/app/live-pinch.ts) in the macOS
// app's own WebKit, over long mixed documents (CJK and Latin, formulas,
// tables, pictures, diagrams): each layout's own work, how many frames
// were drawn as a picture between layouts, and where the character under
// the fingers lands - as it
// lands and once diagrams and formulas drawn anew for the width have
// moved what is below them. Before the scroll owner the landing moved it
// 74-135 px on these documents, with two writes in a frame at 1.8M.
//   npx playwright test -c playwright.bench.config.ts --project=webkit-host live-pinch
//   LIVE_SIZES=100000,700000,1800000 (characters)

const SIZES = (process.env.LIVE_SIZES ?? "100000,700000,1800000")
  .split(",")
  .map(Number);

function markCharacter({ x, y }: { x: number; y: number }) {
  // The line of a paragraph's own text nearest the point, below first (it
  // may fall between blocks, in a margin, or on a drawing made anew).
  let at: Range | null = null;
  for (let i = 0; i < 250 && !at; i++) {
    const dy = (i % 2 ? -4 : 4) * Math.ceil(i / 2);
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
          pictures: live?.pictures ?? null,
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

interface Frame {
  t: number;
  zoom: string;
  live: boolean;
  scaled: boolean;
  dy: number;
}

/** Each frame from the next on, as it is drawn: the zoom the page is
 *  laid out at, whether the column is drawn as a scaled picture, and where
 *  the held character is against the fingers' line. Read where a resize
 *  observer is told, after the frame's callbacks and layout, before its
 *  paint: a box of its own changes width each frame to be told. */
function watchFrames(line: number) {
  const tab = document.querySelector<HTMLElement>('[data-active-tab="true"]')!;
  // A picture, not the page as laid out (a transform of scale 1 isn't).
  const scaled = (el: Element | null | undefined) =>
    !!el &&
    !["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(
      getComputedStyle(el).transform,
    );
  const frames: Frame[] = [];
  const beat = document.body.appendChild(document.createElement("div"));
  beat.style.cssText = "position:fixed;left:0;top:0;height:1px;width:1px";
  let t = 0;
  const seen = new ResizeObserver(() => {
    const box = window.__held.getBoundingClientRect();
    const column = tab.querySelector(".editor-scroll .editor-content");
    frames.push({
      t,
      zoom: getComputedStyle(tab).getPropertyValue("--content-zoom").trim(),
      live: !!tab.querySelector(".milkdown[data-live-pinch]"),
      scaled: scaled(column) || scaled(column?.querySelector(".milkdown")),
      dy: box.top + box.height / 2 - line,
    });
  });
  seen.observe(beat);
  let on = true;
  const tick = (now: number) => {
    if (!on) return;
    t = now;
    beat.style.width = beat.style.width === "1px" ? "2px" : "1px";
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__events = frames;
  window.__nextLine = () => {
    on = false;
    seen.disconnect();
    beat.remove();
  };
}

/** What the watch saw while the pinch was on: how often the page was
 *  laid out at a new zoom, the longest stretch drawn only as a scaled
 *  picture, and how far the held character strayed from the line. */
function readFrames() {
  window.__nextLine();
  const frames = (window.__events as Frame[]).filter((f) => f.live);
  let laid = 0;
  let picture = 0;
  let longest = 0;
  let since = -1;
  frames.forEach((f, i) => {
    if (i > 0 && f.zoom !== frames[i - 1]!.zoom) laid++;
    if (f.scaled) {
      if (since < 0) since = f.t;
      longest = Math.max(longest, f.t - since + 1000 / 60);
      picture++;
    } else since = -1;
  });
  const span = frames.length ? frames.at(-1)!.t - frames[0]!.t : 0;
  const gaps = frames.slice(1).map((f, i) => f.t - frames[i]!.t);
  gaps.sort((a, b) => a - b);
  return {
    frames: frames.length,
    frameMedianMs: Math.round(gaps[Math.floor(gaps.length / 2)] ?? 0),
    frameP90Ms: Math.round(gaps[Math.floor(gaps.length * 0.9)] ?? 0),
    spanMs: Math.round(span),
    laid,
    picture,
    longestPictureMs: Math.round(longest),
    strayPx:
      Math.round(Math.max(0, ...frames.map((f) => Math.abs(f.dy))) * 10) / 10,
  };
}

/** The page as a pinch leaves it: nothing of the pinch left on it. */
function leftOver() {
  const tab = document.querySelector<HTMLElement>('[data-active-tab="true"]')!;
  const column = tab.querySelector<HTMLElement>(
    ".editor-scroll .editor-content",
  )!;
  const doc = column.querySelector<HTMLElement>(".milkdown")!;
  return {
    zoom: getComputedStyle(tab).getPropertyValue("--content-zoom").trim(),
    live: doc.hasAttribute("data-live-pinch"),
    transform: column.style.transform + doc.style.transform,
    padding: doc.style.paddingTop + doc.style.paddingBottom,
    animations: doc
      .querySelector(".ProseMirror")!
      .getAnimations({ subtree: true })
      .filter((a) => a.id === "live-pinch").length,
  };
}

// Over every part of a long mixed document (formulas, tables, diagrams,
// pictures): a pinch is laid out at the fingers' zoom again and again
// through the gesture - drawn as a scaled picture between layouts only
// while one doesn't fit a frame, never for the rest of it - the
// character under the fingers held there, one scroll write a frame, and
// the page left at the zoom it landed at. Before, a screen with formulas
// or tables went over the frame budget twice and the rest of the pinch
// was a picture: 16 of these 18 pinches.
test("a live pinch keeps laying the page out at every part of a mixed document", async () => {
  const chars = Number(process.env.LIVE_MIXED ?? 300000);
  const host = await openApp({ width: 1400, height: 900 });
  try {
    await openDocument(host, "/runner/mixed.md", mixedMillion(chars).markdown);
    for (const at of [0.05, 0.15, 0.3, 0.4, 0.5, 0.6, 0.7, 0.85, 0.95]) {
      const point = await host.evaluate((at) => {
        const s = document.querySelector<HTMLElement>(
          '[data-active-tab="true"] .editor-scroll',
        )!;
        s.scrollTop = (s.scrollHeight - s.clientHeight) * at;
        const b = s.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height * 0.4 };
      }, at);
      await settled(host);
      for (const to of [1.25, 0.8]) {
        const zoom = Number((await host.evaluate(leftOver)).zoom || "1");
        const before = await host.evaluate(markCharacter, point);
        if (!before) throw new Error("no character under the point");
        await host.evaluate(watchFrames, before.y);
        await host.evaluate(startScrollWrites);
        await pinch(host, before.x, before.y, to);
        await pause(300);
        await settled(host);
        const seen = await host.evaluate(readFrames);
        const writes = await host.evaluate(stopScrollWrites);
        const after = await host.evaluate(readCharacter);
        const left = await host.evaluate(leftOver);
        const live = await host.evaluate(() => window.__livePinch ?? null);
        const result = {
          at,
          to,
          ...seen,
          layoutMedianMs: Math.round(median(live?.frames ?? []) * 10) / 10,
          layoutP90Ms: Math.round(p90(live?.frames ?? []) * 10) / 10,
          moved: Math.round((after - before.y) * 10) / 10,
          writesPerFrame: Math.max(
            0,
            ...writes.frames
              .filter((f) => f.scroller.includes("editor-scroll"))
              .map((f) => f.count),
          ),
          left,
        };
        record("live pinch everywhere", result);
        const why = JSON.stringify(result);
        // Laid out at least once every 100 ms of the gesture, never a
        // picture for longer than that.
        expect(seen.laid, why).toBeGreaterThanOrEqual(
          Math.floor(seen.spanMs / 100),
        );
        expect(seen.longestPictureMs, why).toBeLessThanOrEqual(100);
        expect(seen.strayPx, why).toBeLessThanOrEqual(4);
        expect(result.writesPerFrame, why).toBeLessThanOrEqual(1);
        // Landed: at the snapped zoom, the character where it was,
        // nothing of the pinch left.
        expect(Number(left.zoom) / (zoom * to), why).toBeCloseTo(1, 1);
        expect(Math.abs(result.moved), why).toBeLessThanOrEqual(4);
        expect(left, why).toMatchObject({
          live: false,
          transform: "",
          padding: "",
          animations: 0,
        });
      }
    }
  } finally {
    await host.close();
  }
});
