import type { Page } from "@playwright/test";

/** Settings' list: the Appearance group opened if it isn't (a click on it
 *  folds it when a page inside is already shown), then its page: Interface and text
 *  (`界面与正文`) or Themes (`主题`). */
export async function pickAppearance(page: Page, child: "界面与正文" | "主题") {
  const side = page.locator(".sidebar");
  const group = side.getByRole("button", { name: "外观", exact: true });
  if ((await group.getAttribute("aria-expanded")) !== "true")
    await group.click();
  await side.getByRole("button", { name: child, exact: true }).click();
}
