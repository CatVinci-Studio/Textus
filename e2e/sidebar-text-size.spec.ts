import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, treeRow } from "./helpers";
import { pickAppearance } from "./appearance-nav";

// Settings › Appearance › Sidebar text (#825): the sidebar's lists a step
// under the interface's text, or at its size, at every Interface Size.

async function openFolder(page: Page, settings: Record<string, unknown>) {
  await page.addInitScript(() => {
    Object.assign(window, {
      __devFs: { "/proj/alpha.md": "# Alpha\n" },
      __devPickFolder: "/proj",
    });
  });
  await openApp(page, { settings });
  await emit(page, "menu-open-folder");
  await expect(treeRow(page, "alpha.md")).toBeVisible();
}

/** A file row's text size and the interface's body text size, in px. */
const sizes = (page: Page) =>
  treeRow(page, "alpha.md").evaluate((row) => ({
    row: parseFloat(getComputedStyle(row).fontSize),
    body: parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--text-body",
      ),
    ),
  }));

for (const uiTextScale of [0.85, 1, 1.25]) {
  test(`at scale ${uiTextScale} the file tree's text is a step under the interface's by default`, async ({
    page,
  }) => {
    await openFolder(page, { uiTextScale, uiSizeFollowsSystem: false });
    const { row, body } = await sizes(page);
    expect(row).toBeLessThan(body);
  });

  test(`at scale ${uiTextScale} the file tree's text is the interface's when chosen`, async ({
    page,
  }) => {
    await openFolder(page, {
      uiTextScale,
      uiSizeFollowsSystem: false,
      sidebarText: "same",
    });
    const { row, body } = await sizes(page);
    expect(row).toBe(body);
  });
}

test("the choice in Settings changes the sidebar at once", async ({ page }) => {
  await openFolder(page, {});
  const before = await sizes(page);
  // Settings takes the sidebar; the rail's Files brings the tree back.
  const pick = async (option: string) => {
    await emit(page, "menu-settings");
    await pickAppearance(page, "界面");
    await page
      .locator(".settings-fold > summary", { hasText: "界面文字" })
      .click();
    await page.getByRole("combobox", { name: "侧边栏文字" }).click();
    await page.getByRole("option", { name: option }).click();
    await page.getByRole("button", { name: "文件树" }).click();
  };
  await pick("与界面相同");
  await expect.poll(async () => (await sizes(page)).row).toBe(before.body);
  await pick("小一号");
  await expect.poll(async () => (await sizes(page)).row).toBe(before.row);
});
