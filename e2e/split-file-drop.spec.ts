import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, restedOn, settled } from "./helpers";

/*
 * A note dragged from the sidebar onto a window split in two: on its way
 * in it crosses the documents' outer edge, which splits off a third island
 * only once the pointer has been on a document.
 */

async function splitWindow(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__devFs = {
      "/w/left.md": "# Left\n\n" + "Words on the left. ".repeat(40),
      "/w/right.md": "# Right\n\n" + "Words on the right. ".repeat(40),
      "/w/third.md": "# Third\n",
    };
    w.__devPickFolder = "/w";
  });
  await openApp(page, { settings: { language: "en" } });
  await emit(page, "menu-open-folder");
  await page.locator(".tree-row", { hasText: "left.md" }).dblclick();
  // right.md split off beside it, by the documents' right edge.
  const island = (await page.locator("section.island").boundingBox())!;
  await dragRow(page, "right.md", [
    { x: island.x + island.width / 2, y: island.y + island.height / 2 },
    { x: island.x + island.width - 12, y: island.y + island.height / 2 },
  ]);
  await page.mouse.up();
  await expect(page.locator("section.island")).toHaveCount(2);
}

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

/** Every width each document's text takes from now on. */
async function watchWidths(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __widths: number[][] };
    const docs = [...document.querySelectorAll(".ProseMirror")];
    w.__widths = docs.map(() => []);
    const observer = new ResizeObserver(() =>
      docs.forEach((d, i) => w.__widths[i]!.push(Math.round(d.clientWidth))),
    );
    docs.forEach((d) => observer.observe(d));
  });
}

test("a note dragged in across the outer edge to an island's body leaves both islands as they are, its tab room at the row's end", async ({
  page,
}) => {
  await splitWindow(page);
  const islands = page.locator("section.island");
  const left = (await islands.first().boundingBox())!;
  await watchWidths(page);
  const before = await page.evaluate(() =>
    [...document.querySelectorAll(".ProseMirror")].map((d) =>
      Math.round(d.clientWidth),
    ),
  );
  // Straight in from the sidebar, at the height of the text.
  const y = left.y + left.height / 2;
  await dragRow(page, "third.md", [
    { x: left.x - 30, y },
    { x: left.x + left.width / 2, y },
  ]);
  const room = page.locator(".tab-pill-preview");
  await expect(room).toBeVisible();
  // The room stands after the island's own tab, not before it.
  const own = (await page
    .locator('[role="tab"]', { hasText: "left" })
    .boundingBox())!;
  expect((await room.boundingBox())!.x).toBeGreaterThan(own.x);
  // The row's + moves on past the room instead of going under it.
  const add = page.locator(".tab-bar-add").first();
  await expect
    .poll(async () => {
      const r = (await room.boundingBox())!;
      return (await add.boundingBox())!.x >= r.x + r.width;
    })
    .toBe(true);
  // Neither document's text changed width on the way.
  const widths = await page.evaluate(
    () => (window as unknown as { __widths: number[][] }).__widths,
  );
  widths.forEach((seen, i) =>
    expect(new Set([before[i], ...seen])).toEqual(new Set([before[i]])),
  );
  await page.mouse.up();
  await expect(islands).toHaveCount(2);
  await expect(
    page.locator('[role="tab"]', { hasText: "third" }),
  ).toBeVisible();
});

test("into an island and back out to the outer edge, a note splits off there", async ({
  page,
}) => {
  await splitWindow(page);
  const left = (await page.locator("section.island").first().boundingBox())!;
  const y = left.y + left.height / 2;
  await dragRow(page, "third.md", [
    { x: left.x - 30, y },
    { x: left.x + left.width / 2, y },
    { x: left.x + 8, y },
  ]);
  await page.mouse.up();
  await expect(page.locator("section.island")).toHaveCount(3);
});

/** A folder of notes, `open` opened in that order in one island. */
async function notes(page: Page, open: string[]) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__devFs = Object.fromEntries(
      ["a", "b", "c", "new"].map((n) => [`/w/${n}.md`, `# ${n}\n`]),
    );
    w.__devPickFolder = "/w";
  });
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

test("a note dragged straight in across the left edge opens no split on the way; held there a moment it does, and let go it opens there", async ({
  page,
}) => {
  await notes(page, ["a.md"]);
  const sheet = (await page.locator("section.island").first().boundingBox())!;
  const y = sheet.y + sheet.height / 2;
  // Every count of islands drawn while the note passes.
  await page.evaluate(() => {
    const w = window as unknown as { __islands: Set<number> };
    w.__islands = new Set();
    const watch = () => {
      w.__islands.add(document.querySelectorAll("section.island").length);
      requestAnimationFrame(watch);
    };
    watch();
  });
  await dragRow(page, "new.md", [
    { x: sheet.x - 20, y },
    { x: sheet.x + sheet.width / 2, y },
  ]);
  await restedOn(page);
  expect(
    await page.evaluate(() => [
      ...(window as unknown as { __islands: Set<number> }).__islands,
    ]),
  ).toEqual([1]);
  await page.mouse.up();
  await expect(page.locator("section.island")).toHaveCount(1);
  // Straight to the left edge and held: the room opens there.
  await dragRow(page, "new.md", [
    { x: sheet.x - 20, y },
    { x: sheet.x + 10, y },
  ]);
  await expect(page.locator("section.island")).toHaveCount(2);
  await page.mouse.up();
  await expect(page.locator("section.island")).toHaveCount(2);
  await expect(
    page.locator(".island-row").first().locator(".tab-pill"),
  ).toHaveText(["new.md"]);
});
