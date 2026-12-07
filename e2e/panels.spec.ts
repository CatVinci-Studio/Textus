import { expect, test, type Page } from "@playwright/test";
import { emit, openApp } from "./helpers";

// Every panel of the window is one registration (src/shell/panels.ts): each
// can be called out and put away again, the sidebar's by its icon, the
// tabs' by their command and their tab's close.

async function open(page: Page) {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { language: "en", menuBarShown: false } });
}

const body = (page: Page) => page.locator(".sidebar-body");
const tabs = (page: Page) => page.locator(".tab-pill");

test("every panel of the sidebar comes out by its icon, named, and goes back by it", async ({
  page,
}) => {
  await open(page);
  const icons = page.locator(".activity-rail [data-rail-id]");
  const ids = await icons.evaluateAll((all) =>
    all.map((el) => (el as HTMLElement).dataset.railId!),
  );
  expect(ids).toEqual(["tree", "outline", "search", "plugins"]);
  for (const id of ids) {
    const icon = page.locator(`.activity-rail [data-rail-id="${id}"]`);
    await icon.click();
    await expect(icon).toHaveAttribute("aria-pressed", "true");
    await expect(body(page)).toBeVisible();
    await expect(page.locator(".sidebar-title")).toHaveText(
      (await icon.getAttribute("aria-label"))!,
    );
    await icon.click();
    await expect(icon).toHaveAttribute("aria-pressed", "false");
    await expect(body(page)).toHaveCount(0);
  }
  // Settings' list, by the gear at the rail's foot: its tab comes with it.
  const gear = page.locator(".activity-rail-settings");
  await gear.click();
  await expect(gear).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".settings-tab-page")).toBeVisible();
  await gear.click();
  await expect(body(page)).toHaveCount(0);
});

test("every panel that is a tab comes out by its command and goes with its tab", async ({
  page,
}) => {
  await open(page);
  const start = await tabs(page).count();
  const closeFront = async () => {
    await emit(page, "menu-close-tab");
    await expect(tabs(page)).toHaveCount(start);
  };

  await emit(page, "menu-settings");
  await expect(page.locator(".settings-tab-page")).toBeVisible();
  await expect(tabs(page)).toHaveCount(start + 1);
  await closeFront();
  await expect(page.locator(".settings-tab-page")).toHaveCount(0);

  await emit(page, "menu-toggle-agent-panel");
  await expect(page.locator(".ai-tab")).toBeVisible();
  await emit(page, "menu-toggle-agent-panel");
  await expect(page.locator(".ai-tab")).toHaveCount(0);

  // A plugin's page, from the Plugins panel's list.
  await emit(page, "menu-manage-plugins");
  await page
    .locator(".plugins-panel-row")
    .first()
    .locator(".plugins-panel-open")
    .click();
  await expect(tabs(page)).toHaveCount(start + 1);
  await expect(page.locator(".page-tab")).toBeVisible();
  await closeFront();
  await expect(page.locator(".page-tab")).toHaveCount(0);

  // Create, asked for from the Plugins panel's menu.
  await page.locator(".plugins-panel-more").click();
  await page.getByRole("menuitem", { name: "Make your plugin" }).click();
  await expect(page.locator(".create-tab")).toBeVisible();
  await closeFront();
  await expect(page.locator(".create-tab")).toHaveCount(0);
});
