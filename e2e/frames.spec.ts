import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, settled } from "./helpers";
import { markEach, recordFrames } from "./frames/record";
import {
  aligned,
  firstShownShare,
  maxStep,
  sameWidth,
  steadyGap,
  worst,
  type Frame,
  type Miss,
} from "./frames/claims";

// The window's layout held to its motion frame by frame: every island's row
// stays on its sheet while they move, a new island grows from nothing as
// its neighbour gives way, and a tab never changes width under the pointer.
// Stopwatch flows (@perf): a busy machine drops frames.

const AREA = ".main-pane";
const NEW_SHEET = "section.island:not([data-frame-mark])";
const NEW_ROW = ".island-row:not([data-frame-mark])";

async function open(page: Page, width = 1200) {
  await page.setViewportSize({ width, height: 760 });
  await openApp(page, { settings: { menuBarShown: false }, animations: true });
  await settled(page);
}

const aiButton = (page: Page) =>
  page.getByRole("button", { name: "Textus AI" }).first();

/** The islands on screen now, named sheet0, row0, sheet1… for a recording. */
async function islandsNow(page: Page) {
  return {
    ...(await markEach(page, "section.island", "sheet")),
    ...(await markEach(page, ".island-row", "row")),
  };
}

/** A claim's misses as one line: how many frames, the worst and when. */
function told(misses: Miss[]): string {
  const most = worst(misses);
  return most
    ? `${misses.length} frames off, worst ${most.by}px at ${Math.round(most.t)}ms${most.name ? ` (${most.name})` : ""}`
    : "none";
}

/** Each claim's measure, in the run's output: what a failing run quotes. */
function report(name: string, measured: Record<string, unknown>) {
  console.log(`[frames] ${name}: ${JSON.stringify(measured)}`);
}

/** A row stays on its sheet: their sides level in every frame. */
function rowOnSheet(frames: Frame[], sheet: string, row: string) {
  // Laid out at its end width, a shrinking island's row may end short of
  // its sheet mid-slide; it never shows past it.
  const past = frames.flatMap((frame, i) => {
    const s = frame.boxes[sheet];
    const r = frame.boxes[row];
    if (!s || !r) return [];
    const by = r.left + r.shownWidth - s.right;
    return by > 1
      ? [{ frame: i, t: frame.t, by: Math.round(by * 100) / 100 }]
      : [];
  });
  return [...aligned(frames, sheet, row, "left"), ...past];
}

/** The gap a new island opens beside its neighbour as it grows: from
 *  nothing to the layout's gap, never more. */
const GAP_OPENS = 10;

/** Still in the page at the end: a block rebuilt mid-motion would pass
 *  every claim about it by being absent. */
function kept(frames: Frame[], ...names: string[]) {
  for (const name of names)
    expect(frames[frames.length - 1]?.boxes[name], `${name} kept`).toBeTruthy();
}

/**
 * A new island opens at the right of the one there: it and its row grow
 * from nothing, held at the area's right; the old island gives way in the
 * same frames, the gap between them opening no wider than the layout's;
 * each row on its sheet.
 */
function expectIslandGrewIn(name: string, frames: Frame[]) {
  kept(frames, "sheet0", "row0", "added", "addedRow");
  const first = {
    sheet: firstShownShare(frames, "added"),
    row: firstShownShare(frames, "addedRow"),
  };
  const between = steadyGap(
    frames,
    ["sheet0", "right"],
    ["added", "left"],
    GAP_OPENS,
  );
  const atRight = steadyGap(frames, ["added", "right"], ["area", "right"]);
  const oldRow = rowOnSheet(frames, "sheet0", "row0");
  const newRow = rowOnSheet(frames, "added", "addedRow");
  const start = frames[0]!.boxes.sheet0!;
  const end = frames[frames.length - 1]!.boxes.sheet0!;
  const travel = Math.abs(start.right - end.right);
  const step = maxStep(frames, "sheet0");
  report(name, {
    frames: frames.length,
    firstShownShare: first,
    gapBetween: told(between),
    newHeldAtRight: told(atRight),
    oldRowOnSheet: told(oldRow),
    newRowOnSheet: told(newRow),
    oldTravel: Math.round(travel),
    oldMaxStep: step,
  });
  expect
    .soft(first.sheet, "the new sheet starts from nothing")
    .toBeLessThan(0.25);
  expect.soft(first.row, "the new row starts from nothing").toBeLessThan(0.25);
  expect
    .soft(told(between), "the old island gives way in the same frames")
    .toBe("none");
  expect.soft(told(atRight), "the new island stays at the right").toBe("none");
  expect.soft(told(oldRow), "the old row stays on its sheet").toBe("none");
  expect.soft(told(newRow), "the new row stays on its sheet").toBe("none");
  expect.soft(travel, "the old island shrinks").toBeGreaterThan(100);
  expect.soft(step, "the old island never jumps").toBeLessThan(travel * 0.4);
}

test("opening the AI from a document, its island grows from nothing as the document's gives way @perf", async ({
  page,
}) => {
  await open(page);
  const frames = await recordFrames(
    page,
    {
      ...(await islandsNow(page)),
      area: AREA,
      added: NEW_SHEET,
      addedRow: NEW_ROW,
    },
    () => aiButton(page).click(),
  );
  expectIslandGrewIn("a. AI from a document", frames);
});

test("opening the AI with only Settings open, its island grows from nothing as Settings' gives way @perf", async ({
  page,
}) => {
  await open(page);
  await emit(page, "menu-settings");
  const doc = page.locator(".tab-pill").filter({ hasText: "未命名" });
  await doc.click();
  await doc.locator(".tab-pill-close").click();
  await expect(page.locator(".tab-pill")).toHaveText(["设置：通用"]);
  await settled(page);
  const frames = await recordFrames(
    page,
    {
      ...(await islandsNow(page)),
      area: AREA,
      added: NEW_SHEET,
      addedRow: NEW_ROW,
    },
    () => aiButton(page).click(),
  );
  expectIslandGrewIn("b. AI from Settings alone", frames);
});

for (const width of [1200, 640]) {
  test(`toggling the sidebar at ${width}px, the first island slides over, its row stays on it and it never covers the sidebar @perf`, async ({
    page,
  }) => {
    await open(page, width);
    const targets = {
      ...(await islandsNow(page)),
      sidebar: ".app-shell > .sidebar",
    };
    for (const turn of ["first", "second"]) {
      const frames = await recordFrames(page, targets, () =>
        emit(page, "menu-toggle-sidebar"),
      );
      kept(frames, "sheet0", "row0");
      const row = rowOnSheet(frames, "sheet0", "row0");
      const travel = Math.abs(
        frames[0]!.boxes.sheet0!.left -
          frames[frames.length - 1]!.boxes.sheet0!.left,
      );
      const step = maxStep(frames, "sheet0");
      // What shows of the sidebar ends where the island begins, or before.
      const covered = frames.flatMap((frame, i) => {
        const side = frame.boxes.sidebar;
        const sheet = frame.boxes.sheet0;
        if (!side || !sheet || side.shownWidth < 1) return [];
        const by = Math.round(side.left + side.shownWidth - sheet.left);
        return by > 1 ? [{ frame: i, t: frame.t, by }] : [];
      });
      report(`c. sidebar at ${width}, ${turn} toggle`, {
        frames: frames.length,
        sheetTravel: Math.round(travel),
        rowOnSheet: told(row),
        sheetMaxStep: step,
        sidebarCovered: told(covered),
      });
      expect.soft(travel, "the island moves over").toBeGreaterThan(100);
      expect.soft(step, "it never jumps").toBeLessThan(travel * 0.4);
      expect.soft(told(row), "the row stays on its sheet").toBe("none");
      expect
        .soft(told(covered), "the island never covers the sidebar")
        .toBe("none");
      await settled(page);
    }
  });
}

test("splitting right, the new island grows from nothing as the old one gives way @perf", async ({
  page,
}) => {
  await open(page);
  const frames = await recordFrames(
    page,
    {
      ...(await islandsNow(page)),
      area: AREA,
      added: NEW_SHEET,
      addedRow: NEW_ROW,
    },
    () => emit(page, "menu-split-right"),
  );
  expectIslandGrewIn("d. split right", frames);
});

/** Three tabs in one row, the last in front, named tab0…tab2. */
async function threeTabs(page: Page) {
  await open(page);
  await emit(page, "menu-new-file");
  await emit(page, "menu-new-file");
  await expect(page.locator(".tab-pill")).toHaveCount(3);
  await settled(page);
  return markEach(page, ".tab-pill", "tab");
}

test("closing the last of three tabs, the other two keep their widths @perf", async ({
  page,
}) => {
  const tabs = await threeTabs(page);
  const frames = await recordFrames(page, tabs, () =>
    page.locator(".tab-pill").last().locator(".tab-pill-close").click(),
  );
  kept(frames, "tab0", "tab1");
  const resized = sameWidth(frames, ["tab0", "tab1"]);
  report("e. closing the last of three tabs", {
    frames: frames.length,
    resized: told(resized),
  });
  expect(told(resized), "no tab left changes width").toBe("none");
});

test("switching tabs back and forth, no tab changes width @perf", async ({
  page,
}) => {
  const tabs = await threeTabs(page);
  const frames = await recordFrames(
    page,
    tabs,
    async () => {
      for (const at of [0, 2, 1, 2]) {
        await page.locator(".tab-pill").nth(at).click();
        // Real time: a moment on each tab, as the recording measures it.
        await page.waitForTimeout(250);
      }
    },
    400,
  );
  kept(frames, "tab0", "tab1", "tab2");
  const resized = sameWidth(frames, ["tab0", "tab1", "tab2"]);
  report("f. switching tabs", {
    frames: frames.length,
    resized: told(resized),
  });
  expect(told(resized), "no tab changes width").toBe("none");
});

test("resizing the window from 1200 to 900 wide, every row stays on its sheet @perf", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  await expect(page.locator("section.island")).toHaveCount(2);
  await settled(page);
  const frames = await recordFrames(page, await islandsNow(page), () =>
    page.setViewportSize({ width: 900, height: 760 }),
  );
  kept(frames, "sheet0", "row0", "sheet1", "row1");
  const rows = [
    ...rowOnSheet(frames, "sheet0", "row0"),
    ...rowOnSheet(frames, "sheet1", "row1"),
  ];
  const between = steadyGap(frames, ["sheet0", "right"], ["sheet1", "left"]);
  report("g. window 1200 to 900", {
    frames: frames.length,
    rowsOnSheets: told(rows),
    gapBetween: told(between),
  });
  expect.soft(told(rows), "each row stays on its sheet").toBe("none");
  expect.soft(told(between), "the islands keep their gap").toBe("none");
});

/** The notes' module as the page loads it from the dev server. */
interface Notices {
  startProgress(message: string): number;
  endProgress(id: number): void;
}

test("a note going, its copy sinks out where it stood, even the last @perf", async ({
  page,
}) => {
  await open(page);
  // The notes' own module, as the app loaded it (the dev server's).
  const ids = await page.evaluate(async () => {
    const url = "/src/engine/controls/notices.tsx";
    const m = (await import(/* @vite-ignore */ url)) as Notices;
    return [m.startProgress("First"), m.startProgress("Second")];
  });
  await expect(page.locator(".notice")).toHaveCount(2);
  await settled(page);
  // Each note ended in turn: where it stood, and where its copy is drawn
  // in the frame after, and whether the stack's clip still holds it.
  const goes = async (id: number, index: number) =>
    page.evaluate(
      async ({ id, index }) => {
        const note = document.querySelectorAll(".notice")[index]!;
        const was = note.getBoundingClientRect();
        const url = "/src/engine/controls/notices.tsx";
        const m = (await import(/* @vite-ignore */ url)) as Notices;
        m.endProgress(id);
        await new Promise(requestAnimationFrame);
        const copy = document.querySelector(".notice-leaving")!;
        const stack = document.querySelector(".notice-stack")!;
        // Where it was placed, before the exit sinks it.
        for (const run of copy.getAnimations()) {
          run.pause();
          run.currentTime = 0;
        }
        const now = copy.getBoundingClientRect();
        for (const run of copy.getAnimations()) run.play();
        const box = stack.getBoundingClientRect();
        // The stack clips above its top, and below its foot too where it
        // hides all overflow.
        const below =
          getComputedStyle(stack).overflow === "hidden" &&
          now.bottom > box.bottom + 1;
        return {
          off: Math.round(Math.abs(now.top - was.top)),
          clipped: now.top < box.top - 1 || below,
        };
      },
      { id, index },
    );
  // The top one first: the stack shrinks down under it.
  expect(await goes(ids[0]!, 0)).toEqual({ off: 0, clipped: false });
  await settled(page);
  expect(await goes(ids[1]!, 0)).toEqual({ off: 0, clipped: false });
});
