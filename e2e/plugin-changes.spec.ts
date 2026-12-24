import { expect, test, type Page } from "@playwright/test";
import { emit } from "./helpers";
import { hasPlugin, openWithPlugins } from "./plugin-helpers";

// A plugin with an update says on its page what the new version changed,
// before it is installed (#929).

const ID = "catvinci.vim";

/** The plugin's page, 0.0.1 installed, its README in the catalog `readme`;
 *  null: it can't be fetched. */
async function openPage(page: Page, readme: string | null) {
  await page.addInitScript((id) => {
    window.__devCatalogOlder = [id];
  }, ID);
  await page.route(`**/dev-plugins/${ID}/README*.md`, (route) =>
    readme === null ? route.abort() : route.fulfill({ body: readme }),
  );
  await page.setViewportSize({ width: 1200, height: 760 });
  await openWithPlugins(page, { plugins: { [ID]: [] } });
  await emit(page, "menu-manage-plugins");
  await page
    .locator(`.plugins-panel-row[data-plugin="${ID}"] .plugins-panel-open`)
    .click();
  const plugin = page.locator(`[data-plugin-page="${ID}"]`);
  await expect(
    plugin.getByRole("button", { name: /^Update to/ }),
  ).toBeVisible();
  return plugin;
}

test("a plugin's page lists what its update changes, only what is new", async ({
  page,
}) => {
  test.skip(!hasPlugin(ID), "no plugins checkout");
  const plugin = await openPage(
    page,
    "# Vim\n\nKeys.\n\n## Changes\n\n- **0.0.2** - Moves by **words**.\n- **0.0.1** - First version.\n",
  );
  const changes = plugin.locator(".plugin-changes");
  await expect(changes.getByRole("heading")).toContainText("What’s new in");
  await expect(changes.locator("li")).toHaveCount(1);
  await expect(changes.locator("li")).toContainText("Moves by");
  await expect(changes).not.toContainText("First version");
});

test("a plugin with no list of changes says so", async ({ page }) => {
  test.skip(!hasPlugin(ID), "no plugins checkout");
  const plugin = await openPage(page, "# Vim\n\nKeys.\n");
  await expect(plugin).toContainText("doesn’t list what changed");
});

test("offline, the page says the changes couldn't be loaded", async ({
  page,
}) => {
  test.skip(!hasPlugin(ID), "no plugins checkout");
  const plugin = await openPage(page, null);
  await expect(plugin).toContainText("Couldn’t load what changed");
});
