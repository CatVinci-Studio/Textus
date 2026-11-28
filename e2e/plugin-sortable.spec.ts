import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { pluginsCheckout } from "../vite.dev-plugins";
import { restedOn } from "./helpers";
import {
  hasPlugin,
  openPath,
  openWithPlugins,
  tabFrame,
} from "./plugin-helpers";

// A plugin page's sortable (`textus.drag.sortable`), by a board's card:
// one dashed place while it moves, Escape puts it back, let go it moves.

const permissions = (id: string): string[] =>
  JSON.parse(
    readFileSync(
      join(pluginsCheckout()!, "plugins", id, "textus-plugin.json"),
      "utf8",
    ),
  ).permissions ?? [];

const BOARD =
  "---\nkanban-plugin: board\n---\n\n## Todo\n\n- [ ] Outline\n- [ ] Draft\n\n## Done\n\n- [x] Title\n";

const board = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __devFs: Record<string, string> }).__devFs[
        "/work/notes/board.md"
      ],
  );

test("a board's card dragged to another list: one place while it moves, Escape puts it back, let go it moves there", async ({
  page,
}) => {
  test.skip(!hasPlugin("catvinci.kanban"), "no plugins checkout");
  await openWithPlugins(page, {
    plugins: { "catvinci.kanban": permissions("catvinci.kanban") },
    folder: { "/work/notes/board.md": BOARD },
  });
  await openPath(page, "/work/notes/board.md");
  const frame = tabFrame(page);
  const card = frame.locator(".card", { hasText: "Outline" }).first();
  await expect(card).toBeVisible();
  const from = (await card.boundingBox())!;
  const to = (await frame
    .locator(".card", { hasText: "Title" })
    .boundingBox())!;
  const drag = async () => {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height * 0.75, {
      steps: 12,
    });
    await restedOn(page);
  };
  await drag();
  await expect(frame.locator(".tx-drag-source")).toHaveCount(1);
  await expect(frame.locator(".tx-drag-ghost")).toHaveCount(1);
  // The place stands in Done, after Title.
  await expect(
    frame.locator(".list").nth(1).locator(".tx-drag-source"),
  ).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(frame.locator(".tx-drag-source")).toHaveCount(0);
  await expect(frame.locator(".tx-drag-ghost")).toHaveCount(0);
  await expect(frame.locator(".list").nth(0).locator(".card")).toHaveText([
    "Outline",
    "Draft",
  ]);
  expect(await board(page)).toBe(BOARD);
  await drag();
  await page.mouse.up();
  await expect
    .poll(() => board(page))
    .toMatch(
      /## Todo\n\n- \[ \] Draft\n\n## Done\n\n- \[x\] Title\n- \[ \] Outline/,
    );
});
