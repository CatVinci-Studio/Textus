import { expect, test, type Page } from "@playwright/test";
import { openApp, PHONE } from "./helpers";

// A phone's Settings list follows the desktop's sidebar: a group's pages in
// a card of their own under the group's name, each row its page's own name;
// the pages between groups in cards of theirs.

const ANDROID = {
  ...PHONE,
  userAgent:
    "Mozilla/5.0 (Linux; Android 16; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
};

async function openSettings(page: Page) {
  await openApp(page);
  await page.getByRole("button", { name: "菜单", exact: true }).tap();
  await page.getByRole("menuitem", { name: /设置/ }).tap();
}

for (const [device, use, ai] of [
  ["an iPhone", PHONE, false],
  ["an Android phone", ANDROID, true],
] as const)
  test.describe(`on ${device}`, () => {
    test.use(use);

    test("Settings lists the pages under their groups' headings, Themes opening from Appearance's card", async ({
      page,
    }) => {
      await openSettings(page);
      const list = page.locator(".settings-phone-list");
      await expect(list.getByRole("heading")).toHaveText(
        ai
          ? ["外观", "编辑", "文件", "Textus AI", "高级"]
          : ["外观", "编辑", "文件", "高级"],
      );
      // A group's rows are the pages' own names, without the group's.
      const look = list.getByRole("region", { name: "外观" });
      await expect(look.getByRole("button")).toHaveText(["界面与正文", "主题"]);
      await expect(list.getByText("›")).toHaveCount(0);
      // Common leads, in a card of its own; About closes the list.
      const rows = list.getByRole("button");
      await expect(rows.first()).toHaveText("常用");
      await expect(rows.last()).toHaveText("关于");

      // Searching, the results take the list's place.
      const search = page.locator(".settings-search input");
      await search.fill("界面大小");
      await expect(list).toHaveCount(0);
      await expect(
        page.locator(".settings-search-result").first(),
      ).toBeVisible();
      await search.fill("");

      await look.getByRole("button", { name: "主题" }).tap();
      await expect(page.locator(".theme-gallery-item").first()).toBeVisible();
      // The bar over the page still names its group.
      await expect(page.locator(".settings-header")).toContainText(
        "外观 › 主题",
      );
      await page.locator(".settings-bar-back").tap();
      await expect(look).toBeVisible();
    });
  });
