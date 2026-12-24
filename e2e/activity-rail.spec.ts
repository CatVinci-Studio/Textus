import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { pluginsCheckout } from "../vite.dev-plugins";
import { openWithPlugins } from "./plugin-helpers";
import { emit, openApp } from "./helpers";
import { pickAppearance } from "./appearance-nav";
import { misfits } from "./fit";

// With more plugin icons than the rail has room for, they scroll between
// Textus's own and Settings, neither pushed away; one dragged above the
// line is pinned among Textus's own.

const root = pluginsCheckout();

test("plugin icons scroll under the line; one dragged above it is pinned", async ({
  page,
}) => {
  test.skip(!root, "no plugins checkout");
  const dir = join(root!, "plugins");
  const plugins = Object.fromEntries(
    readdirSync(dir).map((id) => [
      id,
      JSON.parse(readFileSync(join(dir, id, "textus-plugin.json"), "utf8"))
        .permissions ?? [],
    ]),
  );
  await page.setViewportSize({ width: 900, height: 480 });
  await openWithPlugins(page, { plugins, language: "zh" });
  const scroll = page.locator(".activity-rail-scroll");
  await expect(scroll.locator(".activity-rail-item").first()).toBeVisible();
  const [height, room] = await scroll.evaluate((s) => [
    s.scrollHeight,
    s.clientHeight,
  ]);
  expect(height).toBeGreaterThan(room);
  // The end with more past it fades; scrolled to the foot, the top does.
  await expect(scroll).toHaveAttribute("data-more-down", "");
  await expect(scroll).not.toHaveAttribute("data-more-up", "");
  await scroll.evaluate((s) => s.scrollTo({ top: s.scrollHeight }));
  await expect(scroll).toHaveAttribute("data-more-up", "");
  await expect(scroll).not.toHaveAttribute("data-more-down", "");
  await scroll.evaluate((s) => s.scrollTo({ top: 0 }));
  // The gear stays at the rail's foot, in the window.
  await expect(page.locator(".activity-rail-settings")).toBeInViewport();
  expect(await misfits(page)).toEqual([]);

  const first = scroll.locator(".activity-rail-item").first();
  const name = await first.getAttribute("aria-label");
  const at = (await first.boundingBox())!;
  const line = (await page.locator(".activity-rail-divider").boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2, line.y - 40, { steps: 10 });
  // One column: the line and the icons above slide aside to let it in,
  // as they do within a group.
  await expect(page.locator(".activity-rail-divider")).toHaveCSS(
    "transform",
    /matrix/,
  );
  await page.mouse.up();
  await expect(
    page
      .locator(".activity-rail-group:not(.activity-rail-scroll)")
      .getByRole("button", { name: name! }),
  ).toBeVisible();
});

test("turned off, the rail comes and goes with the sidebar under the bar's one button", async ({
  page,
}) => {
  await openApp(page, {
    settings: { activityRail: false, menuBarShown: false },
  });
  const rail = page.locator(".activity-rail");
  const button = page.locator(".window-bar-sidebar-toggle");
  await expect(rail).toHaveCount(0);
  await button.click();
  await expect(rail).toBeVisible();
  await expect(page.locator(".sidebar-body")).toBeVisible();
  // No row of tabs over the sidebar: the rail holds them.
  await expect(page.locator(".sidebar-tabs")).toHaveCount(0);
  await button.click();
  await expect(rail).toHaveCount(0);
  await expect(page.locator(".sidebar-body")).toHaveCount(0);
  // Closed from the keyboard by its own rail icon, which goes with it: the
  // keyboard goes back to the bar's button, not to the page's top.
  await button.click();
  await rail.locator(".activity-rail-item[aria-pressed=true]").focus();
  await page.keyboard.press("Enter");
  await expect(rail).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("beside the rail, the sidebar's panel name is drawn on its own row only when chosen", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  await emit(page, "menu-settings");
  await pickAppearance(page, "界面与正文");
  const top = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const title = page.locator(".sidebar-title");
  const island = await top(".main-pane > section.island");
  // Off: the pressed rail icon names the panel, which starts at once.
  expect(await top(".sidebar-body")).toBe(island);
  expect((await title.boundingBox())!.width).toBeLessThanOrEqual(1);
  await page.getByRole("switch", { name: "在侧栏显示面板名称" }).click();
  // On: the name on a row of its own, the panel under it as in 1.4.
  await expect
    .poll(async () => (await title.boundingBox())!.width)
    .toBeGreaterThan(10);
  await expect(title).toHaveText("设置");
  const name = (await title.boundingBox())!;
  // Under the window bar, in the islands' top row.
  expect(name.y).toBeGreaterThanOrEqual(island);
  expect(name.y + name.height).toBeLessThanOrEqual(island + 40);
  await expect.poll(() => top(".sidebar-body")).toBe(island + 40);
});
