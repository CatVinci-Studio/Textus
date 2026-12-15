import { expect, test, type Page } from "@playwright/test";
import {
  emit,
  openApp,
  pasteMarkdown,
  PHONE,
  settled,
  timing,
} from "./helpers";

// Each tab keeps its own zoom: zooming the document on the right leaves
// the one on the left as it was - unless documents zoom together; over
// Settings a zoom does nothing.

const zoomOf = (page: Page, i: number) =>
  page
    .locator("[data-tab-id]")
    .nth(i)
    .evaluate((tab) =>
      parseFloat(
        getComputedStyle(tab).getPropertyValue("--content-zoom") || "1",
      ),
    );

/** A column drawn as laid out, not as a pinch's scaled picture
 *  (live-pinch.ts). */
const AS_LAID = /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/;

async function zoomIn(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  // The wheel still past the rest that ends a pinch (useZoom), on the
  // page's clock: each test that zooms installs it. Then the landing drawn.
  await page.clock.fastForward(500);
  await settled(page);
}

test("a zoom changes only the tab it is over", async ({ page }) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await emit(page, "menu-split-right");
  const sheets = page.locator("section.island");
  await expect(sheets).toHaveCount(2);
  const right = (await sheets.nth(1).boundingBox())!;
  await zoomIn(page, right.x + right.width / 2, right.y + right.height / 2);
  expect(await zoomOf(page, 1)).toBeGreaterThan(1.1);
  expect(await zoomOf(page, 0)).toBe(1);
});

test("zoomed together, a zoom over one document sizes them all", async ({
  page,
}) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, {
    settings: { menuBarShown: false, zoomTogether: true },
  });
  await emit(page, "menu-split-right");
  const sheets = page.locator("section.island");
  await expect(sheets).toHaveCount(2);
  const right = (await sheets.nth(1).boundingBox())!;
  await zoomIn(page, right.x + right.width / 2, right.y + right.height / 2);
  expect(await zoomOf(page, 1)).toBeGreaterThan(1.1);
  expect(await zoomOf(page, 0)).toBe(await zoomOf(page, 1));
});

test("with a text size chosen in Settings, a zoom grows the text, not only the column", async ({
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false, docTextSize: 18 } });
  const doc = page.locator('[data-active-tab="true"] .milkdown').first();
  const size = () =>
    doc.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(await size()).toBe(18);
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  await zoomIn(page, sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  const zoom = await zoomOf(page, 0);
  expect(zoom).toBeGreaterThan(1.1);
  expect(await size()).toBeCloseTo(18 * zoom, 1);
});

test("over Settings, a zoom does nothing", async ({ page }) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await emit(page, "menu-settings");
  const page_ = (await page.locator(".settings-tab").boundingBox())!;
  await zoomIn(page, page_.x + page_.width / 2, page_.y + 200);
  const zooms = await page
    .locator("[data-tab-id]")
    .evaluateAll((tabs) =>
      tabs.map((t) =>
        parseFloat(
          getComputedStyle(t).getPropertyValue("--content-zoom") || "1",
        ),
      ),
    );
  expect(zooms.every((z) => z === 1)).toBe(true);
});

test("a trackpad pinch right after a scroll zooms (Windows: ctrl+wheel in fractions)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  // Two fingers land and drift a little, then spread.
  await page.mouse.wheel(0, 3);
  // Mid-pinch the zoom is the one it began at: the page is drawn scaled
  // from its first frame on (live-pinch.ts). Read in the same task as the
  // pinch, before that frame: it rests (and lands) 150 ms after its last
  // event, sooner than a loaded runner's next round trip.
  const midPinch = await page.evaluate(
    ({ x, y }) => {
      const target = document.elementFromPoint(x, y)!;
      for (let i = 0; i < 12; i++)
        target.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -8.5,
            ctrlKey: true,
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
          }),
        );
      const tab = document.querySelector("[data-tab-id]")!;
      const column = document.querySelector(".editor-content")!;
      return {
        zoom: getComputedStyle(tab).getPropertyValue("--content-zoom") || "1",
        transform: getComputedStyle(column).transform,
      };
    },
    { x: sheet.x + sheet.width / 2, y: sheet.y + sheet.height / 2 },
  );
  expect(parseFloat(midPinch.zoom)).toBe(1);
  expect(midPinch.transform).toMatch(AS_LAID);
  const column = page.locator(".editor-content").first();
  await expect.poll(() => zoomOf(page, 0)).toBeGreaterThan(1.1);
  await expect(column).toHaveCSS("transform", "none");
});

test("zoomed in a narrow window, the text's margin still holds a block's fold caret", async ({
  page,
}) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await page.setViewportSize({ width: 700, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  await zoomIn(page, sheet.x + sheet.width / 2, sheet.y + sheet.height / 2);
  const zoom = await zoomOf(page, 0);
  expect(zoom).toBeGreaterThan(1.1);
  // A drawn block's fold caret (block-fold.css), at the text's left edge.
  const { pane, caret } = await page
    .locator(".editor-content:visible")
    .first()
    .evaluate((el) => {
      const block = document.createElement("div");
      block.className = "block-foldable";
      const fold = block.appendChild(document.createElement("button"));
      fold.className = "block-fold";
      el.querySelector(".milkdown")!.append(block);
      const caret = fold.getBoundingClientRect().left;
      block.remove();
      return { pane: el.getBoundingClientRect().left, caret };
    });
  expect(caret).toBeGreaterThanOrEqual(pane);
});

test.describe("a pinch on a phone", () => {
  test.use(PHONE);

  test("has the caret placed again where its text went", async ({ page }) => {
    await openApp(page);
    const editor = page.locator(".ProseMirror:visible");
    await editor.tap();
    await page.keyboard.type("你好 hello");
    // iOS's WebKit moves its own caret only on a selection change, and
    // reads where to as the zoom lands; WebKit's pinch events, by hand.
    const placed = await editor.evaluate(async (pm) => {
      const box = pm.getBoundingClientRect();
      const at = { clientX: box.left + box.width / 2, clientY: box.top + 20 };
      const pinch = (type: string, scale: number) =>
        window.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), at, { scale }),
        );
      const before = getSelection()!.focusOffset;
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      pinch("gesturestart", 1);
      for (let step = 1; step <= 5; step++)
        pinch("gesturechange", 1 + step / 5);
      await frame();
      await frame();
      // The caret placed again is a selection change; none, the test times out.
      const placed = new Promise<number>((r) =>
        document.addEventListener("selectionchange", () => r(1), {
          once: true,
        }),
      );
      pinch("gestureend", 2);
      const changed = await placed;
      return { changed, same: getSelection()!.focusOffset === before };
    });
    expect(await zoomOf(page, 0)).toBe(2);
    expect(placed.changed).toBeGreaterThan(0);
    expect(placed.same).toBe(true);
    await expect(editor).toBeFocused();
  });
});

test.describe("a pinch on a phone, part way down", () => {
  test.use(PHONE);

  test("lands with the line under the fingers where the pinch drew it", async ({
    page,
  }) => {
    await openApp(page);
    const editor = page.locator(".ProseMirror:visible");
    await editor.tap();
    const paragraph =
      "城市更新不只是拆旧建新，很多居民已经在这里生活了几十年。".repeat(6);
    await pasteMarkdown(page, Array(40).fill(paragraph).join("\n\n"));
    // The text rewraps as it lands: a block's share of its height is not
    // where its characters went. The line held is the one at the column's
    // middle, under a character there.
    const moved = await editor.evaluate(async (pm) => {
      const scroller = pm.closest<HTMLElement>(".editor-scroll")!;
      scroller.scrollTop = scroller.scrollHeight / 2;
      await window.__devAtRest!(scroller);
      const column = pm.closest(".editor-content")!.getBoundingClientRect();
      const x = column.left + column.width / 2;
      const charAt = (y: number) => {
        const hit = document.caretRangeFromPoint(x, y)!;
        const length = hit.startContainer.textContent!.length;
        const char = document.createRange();
        char.setStart(
          hit.startContainer,
          Math.min(hit.startOffset, length - 1),
        );
        char.setEnd(
          hit.startContainer,
          Math.min(hit.startOffset, length - 1) + 1,
        );
        return char;
      };
      // The character under the fingers as they come down: the one held.
      const char = charAt(innerHeight / 2);
      const middle = char.getBoundingClientRect();
      const at = { clientX: x, clientY: middle.top + middle.height / 2 };
      const pinch = (type: string, scale: number) =>
        window.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), at, { scale }),
        );
      pinch("gesturestart", 1);
      for (let step = 1; step <= 5; step++)
        pinch("gesturechange", 1 + step / 5);
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      await frame();
      // Drawn scaled about the fingers: the middle of it stays on them.
      const drawn = char.getBoundingClientRect();
      const before = drawn.top + drawn.height / 2;
      pinch("gestureend", 2);
      // The landing is a frame of its own.
      await frame();
      await frame();
      const now = char.getBoundingClientRect();
      // Hit there again: the box is where the character is drawn.
      const hit = document.caretRangeFromPoint(
        now.left + 1,
        now.top + now.height / 2,
      )!;
      return {
        by: Math.abs(now.top + now.height / 2 - before),
        hit: hit.startContainer === char.startContainer,
      };
    });
    expect(await zoomOf(page, 0)).toBe(2);
    expect(moved.by).toBeLessThan(4);
    expect(moved.hit).toBe(true);

    // The menu's zoom holds the line at the pane's middle the same way.
    const before = await editor.evaluate((pm) => {
      const pane = pm.closest(".editor-scroll")!.getBoundingClientRect();
      const hit = document.caretRangeFromPoint(
        pane.left + pane.width / 2,
        pane.top + pane.height / 2,
      )!;
      const length = hit.startContainer.textContent!.length;
      const char = document.createRange();
      char.setStart(hit.startContainer, Math.min(hit.startOffset, length - 1));
      char.setEnd(
        hit.startContainer,
        Math.min(hit.startOffset, length - 1) + 1,
      );
      window.__held = char;
      // The line's place in the character: held there as it grows.
      const box = char.getBoundingClientRect();
      const line = pane.top + pane.height / 2;
      return { line, share: (line - box.top) / box.height };
    });
    await emit(page, "menu-zoom-in");
    await expect.poll(() => zoomOf(page, 0)).toBeGreaterThan(2);
    const after = await page.evaluate((share) => {
      const box = window.__held!.getBoundingClientRect();
      return box.top + share * box.height;
    }, before.share);
    expect(Math.abs(after - before.line)).toBeLessThan(4);
  });
});

test.describe("a pinch on an Android phone", () => {
  test.use({
    ...PHONE,
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  });

  test("zooms the document by two fingers' spread, as an iPhone's does", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "touches sent by CDP");
    await openApp(page);
    const editor = page.locator(".ProseMirror:visible");
    await editor.tap();
    await page.keyboard.type("hello");
    // The caret set again is iOS's fix alone: here it would cut into a
    // keyboard's composing word.
    await page.evaluate(() => {
      const w = window;
      w.__setAgain = 0;
      const set = Selection.prototype.setBaseAndExtent;
      Selection.prototype.setBaseAndExtent = function (...args) {
        w.__setAgain!++;
        return set.apply(this, args);
      };
    });
    const box = (await editor.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + 120;
    // No gesture events in Android's web view: the touches themselves.
    const cdp = await page.context().newCDPSession(page);
    const fingers = (type: "touchStart" | "touchMove", apart: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: [
          { x: x - apart / 2, y, id: 0 },
          { x: x + apart / 2, y, id: 1 },
        ],
      });
    await fingers("touchStart", 60);
    for (let apart = 70; apart <= 120; apart += 10)
      await fingers("touchMove", apart);
    // Laid out at each step while the fingers move, never drawn scaled.
    await expect(page.locator(".editor-content").first()).toHaveCSS(
      "transform",
      AS_LAID,
    );
    expect(await zoomOf(page, 0)).toBeGreaterThan(1.5);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect.poll(() => zoomOf(page, 0)).toBe(2);
    expect(await page.evaluate(() => window.__setAgain)).toBe(0);
  });

  test("keeps the page from panning as the fingers drift", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "touches sent by CDP");
    await openApp(page);
    await pasteMarkdown(
      page,
      Array.from({ length: 120 }, (_, i) => `Paragraph ${i}.`).join("\n\n"),
    );
    const scroller = page.locator(".editor-scroll:visible");
    await scroller.evaluate((el) => (el.scrollTop = 1000));
    const box = (await scroller.boundingBox())!;
    const x = box.x + box.width / 2;
    const cdp = await page.context().newCDPSession(page);
    const fingers = (
      type: "touchStart" | "touchMove",
      apart: number,
      y: number,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: [
          { x: x - apart / 2, y, id: 0 },
          { x: x + apart / 2, y, id: 1 },
        ],
      });
    // The text where the fingers came down, held there as they drift.
    const mark = (at: { x: number; y: number }) => {
      const hit = document.caretRangeFromPoint(at.x, at.y)!;
      const char = document.createRange();
      char.setStart(hit.startContainer, hit.startOffset);
      char.setEnd(hit.startContainer, hit.startOffset + 1);
      window.__held = char;
      const box = char.getBoundingClientRect();
      return { top: box.top, height: box.height };
    };
    const was = await page.evaluate(mark, { x, y: 400 });
    await fingers("touchStart", 60, 400);
    for (let step = 1; step <= 8; step++)
      await fingers("touchMove", 60 + step * 10, 400 - step * 20);
    // A pan lands on the compositor's next frames.
    await settled(page);
    const now = await page.evaluate(() =>
      window.__held!.getBoundingClientRect(),
    );
    // Grown about the line the fingers came down on, and no pan with it
    // (the fingers went 160px up). Each step holds the character nearest
    // the line, so the gap between two paragraphs may add a few px.
    const grown = now.height / was.height;
    expect(grown).toBeGreaterThan(1.5);
    expect(Math.abs(now.top - (400 - (400 - was.top) * grown))).toBeLessThan(
      12,
    );
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect.poll(() => zoomOf(page, 0)).toBeGreaterThan(1);
  });
});

test("a trackpad's pinch over text as wide as the pane lands where its last step laid it, across too and at the same size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openApp(page, {
    settings: { menuBarShown: false, contentWidth: "full" },
  });
  const editor = page.locator(".ProseMirror:visible");
  await editor.click();
  await pasteMarkdown(page, Array(30).fill("Words ".repeat(60)).join("\n\n"));
  // The column can't grow past the pane: its text starts at its gutter
  // at every step, and the landing moves nothing.
  const edges = await editor.evaluate(async (pm) => {
    const at = {
      clientX: pm.getBoundingClientRect().left + 40,
      clientY: innerHeight / 2,
    };
    const pinch = (type: string, scale: number) =>
      window.dispatchEvent(
        Object.assign(new Event(type, { cancelable: true }), at, { scale }),
      );
    pinch("gesturestart", 1);
    for (let step = 1; step <= 5; step++)
      pinch("gesturechange", 1 + (step * 0.3) / 5);
    await new Promise((r) => requestAnimationFrame(r));
    // The type's size on screen mid pinch is the size it lands at.
    const type = pm.closest<HTMLElement>(".milkdown")!;
    const size = () => parseFloat(getComputedStyle(type).fontSize);
    const drawn = pm.getBoundingClientRect().left;
    const tall = size();
    pinch("gestureend", 1.3);
    // The landing is a frame of its own.
    for (let i = 0; i < 2; i++)
      await new Promise((r) => requestAnimationFrame(r));
    return {
      drawn,
      landed: pm.getBoundingClientRect().left,
      tall,
      landedTall: size(),
    };
  });
  expect(await zoomOf(page, 0)).toBeCloseTo(1.3, 2);
  expect(Math.abs(edges.landed - edges.drawn)).toBeLessThan(2);
  expect(Math.abs(edges.landedTall - edges.tall)).toBeLessThan(0.1);
});

test("in split view, a zoom over the source keeps the line under the pointer", async ({
  page,
}) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await page.locator(".ProseMirror:visible").click();
  await pasteMarkdown(
    page,
    Array.from({ length: 300 }, (_, i) => `Line ${i}`).join("\n"),
  );
  await emit(page, "menu-toggle-split-view");
  const scroller = page.locator(".split-source .cm-scroller");
  await expect(scroller).toBeVisible();
  await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight / 3));
  const box = (await scroller.boundingBox())!;
  const x = box.x + 60;
  const y = box.y + box.height * 0.7;
  const lineAt = () =>
    page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest(".cm-line")?.textContent,
      { x, y },
    );
  await expect.poll(lineAt).toMatch(/^Line \d+/);
  const before = await lineAt();
  // CodeMirror scrolls its pane to the held line in its own next measure:
  // the split's follow must not put back where the pane was before it.
  await zoomIn(page, x, y);
  expect(await zoomOf(page, 0)).toBeGreaterThan(1.1);
  expect(await lineAt()).toBe(before);
});

test("zoomed together, a pinch begun just after another grows from the zoom the first landed at", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await openApp(page, {
    settings: { menuBarShown: false, zoomTogether: true },
  });
  const editor = page.locator(".ProseMirror:visible");
  // Pinch events of `steps`, then the zoom on the window two frames on.
  const pinch = (steps: [string, number][]) =>
    editor.evaluate(async (pm, steps) => {
      const box = pm.getBoundingClientRect();
      const at = { clientX: box.left + 40, clientY: box.top + 40 };
      for (const [type, scale] of steps)
        window.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), at, { scale }),
        );
      // A landing is in a frame of its own.
      for (let i = 0; i < 2; i++)
        await new Promise((r) => requestAnimationFrame(r));
      return document.body.style.getPropertyValue("--content-zoom") || "1";
    }, steps);
  const landed = await pinch([
    ["gesturestart", 1],
    ["gesturechange", 1.5],
    ["gestureend", 1.5],
  ]);
  await pinch([
    ["gesturestart", 1],
    ["gesturechange", 1.2],
  ]);
  // The second pinch outlasts the first one's save.
  await page.clock.fastForward((await timing(page, "ZOOM_REST_MS")) + 100);
  const midPinch = await pinch([]);
  const zooms = { landed, midPinch, end: await pinch([["gestureend", 1.2]]) };
  // The second pinch grows from what the first landed at: the first one's
  // save, falling mid pinch, doesn't put its zoom back.
  expect(zooms.landed).toBe("1.5");
  expect(parseFloat(zooms.midPinch)).toBeCloseTo(1.8, 2);
  expect(parseFloat(zooms.end)).toBeCloseTo(1.8, 2);
});

test("a zoom from the menu mid pinch, or the window losing the pinch's end, lands the pinch first", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  const editor = page.locator(".ProseMirror:visible");
  const column = page.locator(".editor-content:visible").first();
  const pinchTo = (scale: number) =>
    editor.evaluate((pm, scale) => {
      const box = pm.getBoundingClientRect();
      const at = { clientX: box.left + 40, clientY: box.top + 40 };
      for (const [type, s] of [
        ["gesturestart", 1],
        ["gesturechange", scale],
      ] as const)
        window.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), at, {
            scale: s,
          }),
        );
    }, scale);
  const landedWhole = async () => {
    await expect(column).toHaveCSS("transform", "none");
    await expect(
      page.locator('.editor-content[aria-hidden="true"]'),
    ).toHaveCount(0);
  };
  await pinchTo(1.5);
  await emit(page, "menu-zoom-in");
  await expect.poll(() => zoomOf(page, 0)).toBeCloseTo(1.75, 2);
  await landedWhole();
  // No gesture end: the window lost the fingers' pinch.
  await pinchTo(1.2);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(() => zoomOf(page, 0)).toBeCloseTo(2.1, 2);
  await landedWhole();
});

test.describe("Windows' trackpad pinch (ctrl+wheel in fractions)", () => {
  /** Sends the steps; the zoom drawn a frame later. */
  const pinchBy = async (
    page: Page,
    deltas: number[],
    frame?: () => Promise<void>,
  ) => {
    await dispatchPinch(page, deltas);
    if (frame) await frame();
    else
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    return page.evaluate(() => {
      const scroller = [
        ...document.querySelectorAll<HTMLElement>(
          ".editor-scroll, .cm-scroller",
        ),
      ].find((el) => el.offsetWidth > 0)!;
      const tab = scroller.closest<HTMLElement>("[data-tab-id]")!;
      return parseFloat(
        getComputedStyle(tab).getPropertyValue("--content-zoom"),
      );
    });
  };
  const dispatchPinch = (page: Page, deltas: number[]) =>
    page.evaluate(async (deltas) => {
      const scroller = [
        ...document.querySelectorAll<HTMLElement>(
          ".editor-scroll, .cm-scroller",
        ),
      ].find((el) => el.offsetWidth > 0)!;
      const box = scroller.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const target = document.elementFromPoint(x, y)!;
      for (const deltaY of deltas)
        target.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY,
            ctrlKey: true,
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
          }),
        );
    }, deltas);

  test("in Source mode settles on 100% once it rests, not a hair off it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 760 });
    await openApp(page, { settings: { menuBarShown: false } });
    await emit(page, "menu-toggle-source-mode");
    await expect(page.locator(".cm-scroller:visible")).toBeVisible();
    // The page's clock held: a frame is drawn before the pinch rests
    // (150 ms on), as on any screen - a headless runner's frames can come
    // later than that, and the pinch then landed before it was drawn.
    await page.clock.install();
    const midPinch = await pinchBy(page, [-8.5], () => page.clock.runFor(20));
    expect(midPinch).toBeGreaterThan(1.01);
    await page.clock.runFor(400);
    // Left at 101%, the text stayed a little blurred.
    expect(await zoomOf(page, 0)).toBe(1);
  });

  test("keeps its drawn zoom through a step that happens to be whole", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 760 });
    await openApp(page, { settings: { menuBarShown: false } });
    // In one task: the pinch rests 150 ms after its last step.
    await pinchBy(page, [...Array(12).fill(-8.5), -1, -8.5]);
    await expect.poll(() => zoomOf(page, 0)).toBeGreaterThan(1.1);
    await expect(page.locator(".editor-content:visible").first()).toHaveCSS(
      "transform",
      "none",
    );
  });
});

test("each document's own zoom is kept with the window's session and comes back at launch", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.addInitScript(() => {
    const w = window;
    w.__devFs = { "/w/a.md": "# A\n", "/w/b.md": "# B\n" };
    // The last session: a beside b, b zoomed on its own.
    w.__devInvokeResults = {
      update_window_session: null,
      take_pending_window: {
        paths: ["/w/a.md", "/w/b.md"],
        layout: {
          tree: {
            direction: "row",
            sizes: [0.5, 0.5],
            children: [
              { paths: ["/w/a.md"], front: "/w/a.md" },
              { paths: ["/w/b.md"], front: "/w/b.md" },
            ],
          },
          zooms: { "/w/b.md": 1.5 },
        },
      },
    };
  });
  await openApp(page, { settings: { menuBarShown: false } });
  const sheets = page.locator("section.island");
  await expect(sheets).toHaveCount(2);
  await expect.poll(() => zoomOf(page, 1)).toBe(1.5);
  expect(await zoomOf(page, 0)).toBe(1);
  // Zoomed again, the session written keeps it, by the document's path.
  await emit(page, "menu-zoom-in");
  const kept = () =>
    page.evaluate(() => {
      const calls = (window.__devInvokeCalls ?? []) as {
        cmd: string;
        session: { layout: { zooms?: Record<string, number> } | null };
      }[];
      return calls.filter((c) => c.cmd === "update_window_session").at(-1)
        ?.session.layout?.zooms;
    });
  await expect.poll(kept).toMatchObject({
    "/w/a.md": expect.any(Number),
    "/w/b.md": 1.5,
  });
});

test.describe("a pinch on an iPhone, whose gesture events carry no point", () => {
  test.use(PHONE);

  test("zooms about the pane's middle, its preview and its landing alike", async ({
    page,
  }) => {
    await openApp(page);
    const editor = page.locator(".ProseMirror:visible");
    await editor.tap();
    await pasteMarkdown(
      page,
      Array(40).fill("Words to read, line after line. ".repeat(6)).join("\n\n"),
    );
    const result = await editor.evaluate(async (pm) => {
      const scroller = pm.closest<HTMLElement>(".editor-scroll")!;
      scroller.scrollTop = scroller.scrollHeight / 2;
      await window.__devAtRest!(scroller);
      const pane = scroller.getBoundingClientRect();
      const middle = pane.top + pane.height / 2;
      const charAt = () => {
        const hit = document.caretRangeFromPoint(
          pane.left + pane.width / 2,
          middle,
        )!;
        const char = document.createRange();
        char.setStart(hit.startContainer, hit.startOffset);
        char.setEnd(hit.startContainer, hit.startOffset + 1);
        return char;
      };
      // iOS's GestureEvent: a scale, and no clientX or clientY.
      const pinch = (type: string, scale: number) =>
        window.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), { scale }),
        );
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      // The character at the pane's middle stays on its line, through the
      // pinch's picture (live-pinch.ts) and its landing.
      const char = charAt();
      const mid = () => {
        const box = char.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      // The character's middle is up to half a line from the pane's: about
      // the pane's middle, a zoom draws that distance 1.5 times as far.
      const held = middle + (mid() - middle) * 1.5;
      pinch("gesturestart", 1);
      pinch("gesturechange", 1.5);
      // The picture is drawn in a frame of its own, the second on a
      // machine that is busy: read once it has stopped moving.
      await frame();
      for (let i = 0, last = NaN; i < 20 && mid() !== last; i++) {
        last = mid();
        await frame();
      }
      const before = mid();
      pinch("gestureend", 1.5);
      await frame();
      await frame();
      return {
        top: scroller.scrollTop,
        drawnBy: Math.abs(before - held),
        by: Math.abs(mid() - before),
      };
    });
    expect(await zoomOf(page, 0)).toBe(1.5);
    expect(Number.isFinite(result.top)).toBe(true);
    expect(result.drawnBy).toBeLessThan(12);
    expect(result.by).toBeLessThan(6);
  });
});

test("zoomed together, the other documents, beside or kept behind, stay at the place they were read at", async ({
  page,
}) => {
  // The app's own timers moved on at once, not waited out (page.clock).
  await page.clock.install();
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.addInitScript(() => {
    const doc = (name: string) =>
      Array.from(
        { length: 60 },
        (_, i) => `${name} ${i}: ${"words to read on and on ".repeat(8)}`,
      ).join("\n\n");
    const w = window;
    w.__devFs = {
      "/w/a.md": doc("A"),
      "/w/b.md": doc("B"),
      "/w/c.md": doc("C"),
    };
    // a on the left; b and c on the right, b in front.
    w.__devInvokeResults = {
      update_window_session: null,
      take_pending_window: {
        paths: ["/w/a.md", "/w/b.md", "/w/c.md"],
        layout: {
          tree: {
            direction: "row",
            sizes: [0.5, 0.5],
            children: [
              { paths: ["/w/a.md"], front: "/w/a.md" },
              { paths: ["/w/b.md", "/w/c.md"], front: "/w/b.md" },
            ],
          },
        },
      },
    };
  });
  await openApp(page, {
    settings: { menuBarShown: false, zoomTogether: true },
  });
  const sheets = page.locator("section.island");
  await expect(sheets).toHaveCount(2);
  const pane = (name: string) =>
    page
      .locator(".editor-scroll", { has: page.getByText(`${name} 0:`) })
      .first();
  const tab = (name: string) =>
    page.locator('[role="tab"]').filter({
      has: page.locator(".tab-pill-title", { hasText: new RegExp(`^${name}`) }),
    });
  // The paragraph at the top of a document's pane.
  const atTop = (name: string) =>
    pane(name).evaluate((scroller) => {
      const top = scroller.getBoundingClientRect().top;
      const block = [...scroller.querySelectorAll(".ProseMirror > p")].find(
        (p) => p.getBoundingClientRect().bottom > top,
      );
      return block?.textContent?.split(":")[0];
    });
  const scrollTo = (name: string) =>
    pane(name).evaluate(async (scroller) => {
      scroller.scrollTop = scroller.scrollHeight / 2;
      await window.__devAtRest!(scroller);
    });
  await expect(pane("B")).toBeVisible();
  await scrollTo("B");
  const b = await atTop("B");
  await tab("c").click();
  await expect(pane("C")).toBeVisible();
  await scrollTo("A");
  const a = await atTop("A");
  const right = (await sheets.nth(1).boundingBox())!;
  await zoomIn(page, right.x + right.width / 2, right.y + right.height / 2);
  expect(await zoomOf(page, 0)).toBeGreaterThan(1.1);
  // Beside: where it was read.
  expect(await atTop("A")).toBe(a);
  // Kept behind, and shown again: the same.
  await tab("b").click();
  await expect(pane("B")).toBeVisible();
  expect(await atTop("B")).toBe(b);
});

test("the document's corner tells a zoom that isn't 100%, and pressed undoes it", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  const readout = page.locator(".zoom-readout");
  await expect(readout).toHaveCount(0);
  await emit(page, "menu-zoom-in");
  await expect(readout).toHaveText("110%");
  await readout.click();
  await expect.poll(() => zoomOf(page, 0)).toBe(1);
  await expect(readout).toHaveCount(0);
});

test("a pinch closes the menu open over the text as it begins", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  const editor = page.locator(".ProseMirror:visible");
  await editor.click();
  await page.keyboard.type("Some words to open a menu over.");
  await editor.locator("p").first().click({ button: "right" });
  const menu = page.locator(".context-menu");
  await expect(menu).toBeVisible();
  await editor.evaluate((pm) => {
    const box = pm.getBoundingClientRect();
    const at = { clientX: box.left + 40, clientY: box.top + 40 };
    for (const [type, scale] of [
      ["gesturestart", 1],
      ["gesturechange", 1.3],
    ] as const)
      window.dispatchEvent(
        Object.assign(new Event(type, { cancelable: true }), at, { scale }),
      );
  });
  await expect(menu).toHaveCount(0);
});
