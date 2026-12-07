import { expect, test } from "@playwright/test";
import { emit, openApp, settled } from "../../e2e/helpers";

// The sidebar's tree timed frame by frame (e2e/sidebar-panels.spec.ts has
// the rest).

test("a folder folding above, the folders' rows below glide up whole, none drawn over by the next @perf", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const fs: Record<string, string> = {};
    for (const name of ["a1", "a2", "a3", "a4", "a5", "a6"])
      fs[`/proj/A/${name}/x.md`] = "# X\n";
    for (const name of ["b1", "b2", "b3", "b4", "b5"])
      fs[`/proj/B/${name}/x.md`] = "# X\n";
    const w = window;
    w.__devFs = fs;
    w.__devPickFolder = "/proj";
  });
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false }, animations: true });
  await emit(page, "menu-open-folder");
  const row = (name: string) =>
    page.locator(".tree-row", { has: page.getByText(name, { exact: true }) });
  await row("A").click();
  await row("B").click();
  await expect(row("b5")).toBeVisible();
  await settled(page);
  // Watched frame by frame as A folds, until the glide has come to rest:
  // the name in each of B's rows is what the window shows at its middle,
  // not the next row's box.
  await page.evaluate(() => {
    const w = window;
    w.__covered = [];
    w.__watch = true;
    const look = () => {
      for (const label of document.querySelectorAll<HTMLElement>(
        '[data-drop-dir="/proj/B"] .dir-children .tree-label',
      )) {
        const box = label.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + 4,
          box.top + box.height * 0.75,
        );
        if (hit && !label.closest(".tree-row")!.contains(hit))
          w.__covered!.push(label.textContent ?? "");
      }
      if (w.__watch) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await row("A").click();
  await settled(page);
  const covered = await page.evaluate(() => {
    window.__watch = false;
    return window.__covered;
  });
  expect(covered).toEqual([]);
});
