import { expect, test } from "@playwright/test";
import { openApp } from "../../e2e/helpers";
import { openPath } from "../../e2e/plugin-helpers";

// Embeds timed frame by frame (e2e/embeds.spec.ts has the rest).

// Placed only as the editor's size changed, a folded heading's caret was
// left where it was when a diagram above folded: the fold is no transaction
// and the editor may keep its size. With the motion on, it glides along.
test("a diagram folding keeps a folded heading's caret below it with its heading, frame by frame as it glides @perf", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__devFiles = {
      "/work/d.md":
        "before\n\n```mermaid\ngraph TD\n  A --> B\n  B --> C\n```\n\n## Two\n\ntail\n",
    };
  });
  await openApp(page, { animations: true });
  await openPath(page, "/work/d.md");
  const doc = page.locator('[data-active-tab="true"] .ProseMirror');
  await expect(doc.locator(".mermaid-preview svg")).toBeVisible();
  // The heading below folded: its caret stands beside it.
  await doc.locator("h2").hover();
  await page
    .locator('[data-active-tab="true"] .block-handle .block-handle-fold')
    .click();
  await expect(doc.getByText("tail")).toBeHidden();
  await expect(page.locator(".heading-fold-mark")).toBeVisible();
  // Frame by frame as the diagram folds: the caret keeps to its heading.
  const apart = await doc.evaluate(async (pm) => {
    const heading = pm.querySelector("h2")!;
    const mark = document.querySelector(".heading-fold-mark")!;
    const gap = () =>
      mark.getBoundingClientRect().top - heading.getBoundingClientRect().top;
    const settled = gap();
    pm.querySelector<HTMLElement>(".mermaid-block > .block-fold")!.click();
    const off: number[] = [];
    for (let frame = 0; frame < 12; frame++) {
      await new Promise((r) => requestAnimationFrame(r));
      off.push(Math.abs(gap() - settled));
    }
    return off;
  });
  expect(Math.max(...apart)).toBeLessThan(2);
});
