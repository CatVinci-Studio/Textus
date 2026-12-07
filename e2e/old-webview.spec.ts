import { expect, test } from "@playwright/test";
import { openApp, PHONE } from "./helpers";

test.describe("on an Android phone whose WebView stopped updating", () => {
  test.use({
    ...PHONE,
    userAgent:
      "Mozilla/5.0 (Linux; Android 12; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/92.0.4515.131 Mobile Safari/537.36",
  });

  test("says which WebView to update instead of starting", async ({ page }) => {
    await openApp(page, { ready: ".app-error" });
    const notice = page.getByRole("alert");
    await expect(
      notice.getByRole("heading", { name: "需要更新 Android System WebView" }),
    ).toBeVisible();
    await expect(notice).toContainText("92.0.4515.131");
    await expect(notice).toContainText("105");
    await expect(page.locator(".ProseMirror")).toHaveCount(0);
  });
});
