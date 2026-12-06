import { expect, test, type Page } from "@playwright/test";
import { openApp, pasteMarkdown } from "../../e2e/helpers";

// A table's rows and columns timed frame by frame
// (e2e/table-tools.spec.ts has the rest).

const TABLE = "| a | b |\n| --- | --- |\n| 1 | 2 |\n";

async function open(page: Page, markdown = TABLE, animations = false) {
  await page.setViewportSize({ width: 1200, height: 760 });
  // No completion: its suggestion, waiting at the caret in a cell, widens
  // the column under the pointer on its way to the tools.
  await openApp(page, {
    settings: { menuBarShown: false, language: "en", enableCompletion: false },
    animations,
  });
  await page.locator(".ProseMirror:visible").first().click();
  await pasteMarkdown(page, markdown);
  return page.locator(".table-wrapper").first();
}

test("a row or column added opens up, and one dragged glides into its place @perf", async ({
  page,
}) => {
  const table = await open(page, TABLE, true);
  const moving = (cell: string) =>
    table
      .locator(cell)
      .evaluate((el) =>
        el.getAnimations().some((a) => a.playState !== "finished"),
      );
  // Tab in the last cell adds a row.
  await table.locator("td").last().click();
  await page.keyboard.press("Tab");
  await expect(table.locator("tr")).toHaveCount(3);
  expect(await moving("tr:last-child td >> nth=0")).toBe(true);
  // A column added before the last: the last one slides over.
  await table.locator("th").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Insert Column Right" }).click();
  await expect(table.locator("tr").first().locator("th")).toHaveCount(3);
  expect(await moving("tr:first-child th >> nth=1")).toBe(true);
  expect(await moving("tr:first-child th >> nth=2")).toBe(true);
  // The last row pulled to the top lands there, not snapped.
  await table.locator("tr:last-child td").first().hover();
  const grip = page.locator(".table-grip-row");
  const g = (await grip.boundingBox())!;
  const top = (await table.locator("td").first().boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2, top.y + 2, { steps: 8 });
  await page.mouse.up();

  await expect(table.locator("tbody tr:nth-child(2) td").first()).toHaveText(
    "",
  );
  // One pulled a little and let go glides back home, not snapped.
  await table.locator("tbody tr:last-child td").first().hover();
  const g2 = (await grip.boundingBox())!;
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
  await page.mouse.down();
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2 - 10, {
    steps: 4,
  });
  await page.mouse.up();
  expect(await moving("tbody tr:last-child td >> nth=0")).toBe(true);
});
