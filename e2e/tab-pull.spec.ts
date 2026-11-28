import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, restedOn, settled } from "./helpers";

/*
 * A tab pulled out of its row onto another island's: the places it can go
 * follow the islands as they are, the window changing under the drag.
 */

async function twoIslands(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__devFs = Object.fromEntries(
      ["a", "b", "c", "d"].map((n) => [`/w/${n}.md`, `# ${n}\n`]),
    );
    w.__devPickFolder = "/w";
  });
  await openApp(page, { settings: { language: "en" }, animations: true });
  await emit(page, "menu-open-folder");
  for (const name of ["a.md", "b.md", "c.md", "d.md"])
    await page.locator(`.tree-row[data-path="/w/${name}"]`).dblclick();
  // d.md and then c.md split off to the right: a, b | c, d.
  await emit(page, "menu-split-right");
  await expect(page.locator("section.island")).toHaveCount(2);
  const tab = (name: string) => page.locator(".tab-pill", { hasText: name });
  await tab("b.md").click();
  await settled(page);
}

/** The tabs of the row c.md is in (the right island's). */
const row = (page: Page) =>
  page
    .locator(".main-pane .tab-bar", {
      has: page.locator(".tab-pill", { hasText: "c.md" }),
    })
    .locator(".tab-pill");

/** Pulls a.md out of the left row, lets `change` alter the window, and
 *  lets go just past the middle of the right row's first tab. */
async function pullAcross(page: Page, change: () => Promise<void>) {
  const right = await row(page).allTextContents();
  const a = (await page
    .locator(".tab-pill", { hasText: "a.md" })
    .boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 160, { steps: 10 });
  await change();
  await settled(page);
  // Where the right row's first tab now stands.
  const first = (await row(page).first().boundingBox())!;
  await page.mouse.move(
    first.x + first.width * 0.9,
    first.y + first.height / 2,
    { steps: 12 },
  );
  await restedOn(page);
  await page.mouse.up();
  await expect(row(page)).toHaveText([right[0]!, "a.md", ...right.slice(1)]);
}

test("the sidebar closed while a tab is pulled: let go on the other row, it lands at the slot under the pointer", async ({
  page,
}) => {
  await twoIslands(page);
  await pullAcross(page, async () => {
    await emit(page, "menu-toggle-sidebar");
    await expect(page.locator(".tree-row").first()).toBeHidden();
  });
});

test("the window narrowed while a tab is pulled: the same", async ({
  page,
}) => {
  await twoIslands(page);
  await pullAcross(page, () =>
    page.setViewportSize({ width: 1000, height: 700 }),
  );
});
