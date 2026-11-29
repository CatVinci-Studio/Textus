import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, settled } from "./helpers";

/*
 * Files dragged from the sidebar onto the tab rows: one dashed place for
 * each where it will open, the files' pill at the pointer and never a
 * second tab; let go, they open there; given up, the rows are as they were.
 */

async function dragRow(
  page: Page,
  name: string,
  path: { x: number; y: number }[],
) {
  const row = (await page
    .locator(".tree-row", { hasText: name })
    .boundingBox())!;
  await page.mouse.move(row.x + 20, row.y + row.height / 2);
  await page.mouse.down();
  for (const to of path) await page.mouse.move(to.x, to.y, { steps: 8 });
}

/** A folder of notes, `open` opened in that order in one island. */
/** A folder of notes (a, b, c, new, next and `more`), `open` opened in
 *  that order in one island. */
async function notes(page: Page, open: string[], more: string[] = []) {
  await page.addInitScript(
    (names) => {
      const w = window as unknown as Record<string, unknown>;
      w.__devFs = Object.fromEntries(names.map((n) => [`/w/${n}`, `# ${n}\n`]));
      w.__devPickFolder = "/w";
    },
    ["a.md", "b.md", "c.md", "new.md", "next.md", ...more],
  );
  await openApp(page, { settings: { language: "en" }, animations: true });
  await emit(page, "menu-open-folder");
  for (const name of open)
    await page.locator(`.tree-row[data-path="/w/${name}"]`).dblclick();
  await expect(page.locator(".tab-pill")).toHaveCount(open.length);
  await settled(page);
}

const tab = (page: Page, name: string) =>
  page.locator(".tab-bar .tab-pill", { hasText: name });

/** What the rows show while a file is dragged over them: every pill with
 *  its title on screen, and the places drawn as a dashed outline. */
function rowsShown(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".tab-bar .tab-pill")].map(
      (pill) => {
        const title = pill.querySelector(".tab-pill-title");
        const box = pill.getBoundingClientRect();
        return {
          title: pill.textContent?.trim() ?? "",
          left: Math.round(box.left),
          right: Math.round(box.right),
          shown: !!title && getComputedStyle(title).visibility === "visible",
          dashed: getComputedStyle(pill).backgroundImage.includes("svg"),
        };
      },
    ),
  );
}

test("a note from the sidebar over a tab row: one dashed place where it will stand, the pill at the pointer; let go, it stands there", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md"]);
  const a = (await tab(page, "a.md").boundingBox())!;
  const y = a.y + a.height / 2;
  await dragRow(page, "new.md", [{ x: a.x + a.width * 0.9, y }]);
  // Once the row has made room (the frame clock's slide).
  await expect
    .poll(async () => {
      const rows = await rowsShown(page);
      const places = rows.filter((r) => r.dashed);
      const [place] = places;
      const at = (name: string) => rows.find((r) => r.title === name)!;
      return {
        // Never a second tab: the note shows only as the pill at the pointer.
        second: rows.filter((r) => r.title === "new.md" && r.shown).length,
        places: places.length,
        // Between a and b, over no tab.
        between:
          !!place &&
          place.left >= at("a.md").right - 1 &&
          place.right <= at("b.md").left + 1 &&
          rows.every(
            (r) =>
              r === place ||
              r.right <= place.left + 1 ||
              r.left >= place.right - 1,
          ),
      };
    })
    .toEqual({ second: 0, places: 1, between: true });
  await expect(page.locator(".tree-drag-ghost")).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator(".tab-bar .tab-pill")).toHaveText([
    "a.md",
    "new.md",
    "b.md",
    "c.md",
  ]);
  await expect(tab(page, "new.md")).toHaveClass(/tab-pill-active/);
  await settled(page);
  expect((await rowsShown(page)).filter((r) => r.dashed)).toEqual([]);
});

test("a note already open dragged over its island: no second tab for it, during the drag or after", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md"]);
  await tab(page, "c.md").click();
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  await dragRow(page, "a.md", [
    { x: sheet.x + sheet.width / 2, y: sheet.y + sheet.height / 2 },
  ]);
  await settled(page);
  const rows = await rowsShown(page);
  expect(rows.filter((r) => r.title === "a.md")).toHaveLength(1);
  expect(rows.filter((r) => r.dashed)).toHaveLength(1);
  await page.mouse.up();
  await expect(page.locator(".tab-bar .tab-pill")).toHaveText([
    "a.md",
    "b.md",
    "c.md",
  ]);
  await expect(tab(page, "a.md")).toHaveClass(/tab-pill-active/);
  // Onto its row past c, it moves there.
  await tab(page, "b.md").click();
  const c = (await tab(page, "c.md").boundingBox())!;
  await dragRow(page, "a.md", [
    { x: c.x + c.width - 4, y: c.y + c.height / 2 },
  ]);
  await settled(page);
  const moving = await rowsShown(page);
  expect(moving.filter((r) => r.title === "a.md")).toHaveLength(1);
  expect(moving.filter((r) => r.dashed).map((r) => r.title)).toEqual(["a.md"]);
  await page.mouse.up();
  await expect(page.locator(".tab-bar .tab-pill")).toHaveText([
    "b.md",
    "c.md",
    "a.md",
  ]);
});

test("Escape or a let-go back on the sidebar leaves the row as it was", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md"]);
  await settled(page);
  const b = (await tab(page, "b.md").boundingBox())!;
  const y = b.y + b.height / 2;
  const before = await rowsShown(page);
  await dragRow(page, "new.md", [{ x: b.x + b.width + 40, y }]);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  // Once the row has closed the room (the frame clock's slide).
  await expect.poll(() => rowsShown(page)).toEqual(before);
  await dragRow(page, "new.md", [
    { x: b.x + b.width + 40, y },
    { x: 60, y: 300 },
  ]);
  await page.mouse.up();
  // Once the row has closed the room (the frame clock's slide).
  await expect.poll(() => rowsShown(page)).toEqual(before);
});

test("several notes from the sidebar over a tab row: a dashed place for each, in order; let go, they stand there in that order", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md"]);
  await tab(page, "a.md").click();
  const row = (name: string) =>
    page.locator(`.tree-row[data-path="/w/${name}"]`);
  // A pick starts from the open file's row: a.md let go of again.
  await row("new.md").click({ modifiers: ["ControlOrMeta"] });
  await row("a.md").click({ modifiers: ["ControlOrMeta"] });
  await row("next.md").click({ modifiers: ["ControlOrMeta"] });
  await expect(page.locator(".tab-bar .tab-pill")).toHaveText(["a.md", "b.md"]);
  await settled(page);
  const a = (await tab(page, "a.md").boundingBox())!;
  await dragRow(page, "next.md", [
    { x: a.x + a.width * 0.9, y: a.y + a.height / 2 },
  ]);
  await expect
    .poll(async () => {
      const rows = await rowsShown(page);
      return {
        shown: rows.filter((r) => r.shown).map((r) => r.title),
        places: rows.filter((r) => r.dashed).length,
      };
    })
    .toEqual({ shown: ["a.md", "b.md"], places: 2 });
  await page.mouse.up();
  await expect(page.locator(".tab-bar .tab-pill")).toHaveText([
    "a.md",
    "new.md",
    "next.md",
    "b.md",
  ]);
});

const rooms = (page: Page) => page.locator(".tab-pill-room");
const tabsShown = (page: Page) =>
  page.locator(".tab-bar .tab-pill:not(.tab-pill-room)");

test("let go outside the window, nothing opens and the room goes", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md"]);
  const b = (await tab(page, "b.md").boundingBox())!;
  await dragRow(page, "new.md", [{ x: b.x + b.width + 30, y: b.y + 10 }]);
  await expect(rooms(page)).toHaveCount(1);
  await page.mouse.move(1400, b.y + 10, { steps: 6 });
  await page.mouse.up();
  await expect(rooms(page)).toHaveCount(0);
  await expect(tabsShown(page)).toHaveText(["a.md", "b.md"]);
});

test("the sidebar closed mid-drag: the slot is read where the tabs now stand", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md"]);
  const bar = (await page.locator(".tab-bar").first().boundingBox())!;
  await dragRow(page, "new.md", [
    { x: bar.x + 200, y: bar.y + bar.height / 2 },
  ]);
  await emit(page, "menu-toggle-sidebar");
  await expect(page.locator(".tree-row").first()).toBeHidden();
  await settled(page);
  const b = (await tab(page, "b.md").boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.9, b.y + b.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(tabsShown(page)).toHaveText(["a.md", "b.md", "new.md", "c.md"]);
});

/** Where the room stands among the row's pills, left to right. */
const roomSlot = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".tab-bar .tab-pill")]
      .map((pill) => ({
        room: pill.classList.contains("tab-pill-room"),
        x: pill.getBoundingClientRect().left,
      }))
      .sort((p, q) => p.x - q.x)
      .findIndex((p) => p.room),
  );

const frameMoving = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __devFrameMoving: () => boolean }
    ).__devFrameMoving(),
  );

test("let go while the sidebar is still sliding shut: the file opens where its room is shown, not where the pointer will be once the tabs arrive", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md"]);
  const b = (await tab(page, "b.md").boundingBox())!;
  const c = (await tab(page, "c.md").boundingBox())!;
  // Past b's middle, short of c's: the room between them.
  await dragRow(page, "new.md", [
    { x: (b.x + b.width / 2 + c.x + c.width / 2) / 2, y: b.y + b.height / 2 },
  ]);
  await settled(page);
  expect(await roomSlot(page)).toBe(2);
  // A long slide, so the drop comes while it runs. Without the sidebar the
  // pointer is past the row's last tab, but the pointer has not moved: the
  // room stays where it was shown.
  await page.addStyleTag({ content: ":root { --dur-settle: 4s !important; }" });
  await emit(page, "menu-toggle-sidebar");
  await expect.poll(() => frameMoving(page)).toBe(true);
  expect(await roomSlot(page)).toBe(2);
  await page.mouse.up();
  expect(await frameMoving(page)).toBe(true);
  await expect(tabsShown(page)).toHaveText(["a.md", "b.md", "new.md", "c.md"]);
});

test("flicked across the row, the room follows one way and settles under the pointer", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md"]);
  const a = (await tab(page, "a.md").boundingBox())!;
  const c = (await tab(page, "c.md").boundingBox())!;
  const y = a.y + a.height / 2;
  await dragRow(page, "new.md", [{ x: a.x + 5, y }]);
  await expect(rooms(page)).toHaveCount(1);
  // Every place the room is drawn at from here on.
  await page.evaluate(() => {
    const w = window as unknown as { __xs: number[] };
    w.__xs = [];
    const watch = () => {
      const room = document.querySelector(".tab-pill-room");
      if (room) w.__xs.push(room.getBoundingClientRect().left);
      requestAnimationFrame(watch);
    };
    watch();
  });
  await page.mouse.move(c.x + c.width + 40, y, { steps: 3 });
  await expect
    .poll(async () => (await rooms(page).boundingBox())!.x)
    .toBeGreaterThanOrEqual(c.x + c.width - 1);
  const xs = await page.evaluate(
    () => (window as unknown as { __xs: number[] }).__xs,
  );
  // Never back the way it came.
  xs.forEach((x, i) => expect(x).toBeGreaterThanOrEqual((xs[i - 1] ?? x) - 1));
  await page.mouse.up();
  await expect(tabsShown(page)).toHaveText(["a.md", "b.md", "c.md", "new.md"]);
});

test("in a row too full to show every tab, the room is scrolled into view", async ({
  page,
}) => {
  const many = Array.from({ length: 14 }, (_, i) => `m${i}-a-long-name.md`);
  await notes(page, many, many);
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  await dragRow(page, "new.md", [
    { x: sheet.x + sheet.width / 2, y: sheet.y + sheet.height / 2 },
  ]);
  const add = page.locator(".tab-bar-add").first();
  await expect
    .poll(async () => {
      const room = (await rooms(page).boundingBox())!;
      const bar = (await page.locator(".tab-bar").first().boundingBox())!;
      return (
        room.x >= bar.x &&
        room.x + room.width <= (await add.boundingBox())!.x + 1
      );
    })
    .toBe(true);
  await page.mouse.up();
  await expect(tab(page, "new.md")).toHaveClass(/tab-pill-active/);
});

test("back and forth between two islands' rows, one room at a time; let go, one tab", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md"]);
  await emit(page, "menu-split-right");
  await expect(page.locator("section.island")).toHaveCount(2);
  await settled(page);
  const bars = page.locator(".tab-bar");
  const left = (await bars.first().boundingBox())!;
  const right = (await bars.last().boundingBox())!;
  await dragRow(page, "new.md", [
    { x: left.x + 120, y: left.y + left.height / 2 },
  ]);
  for (let i = 0; i < 3; i++) {
    await expect(bars.first().locator(".tab-pill-room")).toHaveCount(1);
    await expect(rooms(page)).toHaveCount(1);
    await page.mouse.move(right.x + 120, right.y + right.height / 2, {
      steps: 6,
    });
    await expect(bars.last().locator(".tab-pill-room")).toHaveCount(1);
    await expect(rooms(page)).toHaveCount(1);
    await page.mouse.move(left.x + 120, left.y + left.height / 2, {
      steps: 6,
    });
  }
  await page.mouse.up();
  await expect(tab(page, "new.md")).toHaveCount(1);
  await expect(rooms(page)).toHaveCount(0);
});

test("two open notes dragged together between two others: they stand there side by side, in order", async ({
  page,
}) => {
  await notes(page, ["a.md", "b.md", "c.md", "next.md"]);
  const row = (name: string) =>
    page.locator(`.tree-row[data-path="/w/${name}"]`);
  // A pick starts from the open file's row (next.md): let go of again.
  await row("a.md").click({ modifiers: ["ControlOrMeta"] });
  await row("next.md").click({ modifiers: ["ControlOrMeta"] });
  await row("b.md").click({ modifiers: ["ControlOrMeta"] });
  await settled(page);
  const c = (await tab(page, "c.md").boundingBox())!;
  await dragRow(page, "a.md", [
    { x: c.x + c.width * 0.9, y: c.y + c.height / 2 },
  ]);
  await expect(rooms(page)).toHaveCount(2);
  await page.mouse.up();
  await expect(tabsShown(page)).toHaveText(["c.md", "a.md", "b.md", "next.md"]);
});
