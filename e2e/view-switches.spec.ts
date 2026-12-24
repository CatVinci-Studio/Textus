import { expect, test, type Page } from "@playwright/test";
import { PHONE, TABLET, emit, openApp, pasteMarkdown } from "./helpers";

// How the window looks and which view a document is in, switched without
// opening Settings: by key, from View, and from the page's own corner.

const corner = (page: Page) =>
  page.getByRole("button", { name: "Editing view", exact: true });
const pick = async (page: Page, name: string) =>
  page.getByRole("menuitemradio", { name }).click();
const editor = (page: Page) =>
  page.locator('[data-active-tab="true"] .ProseMirror');
const saved = (page: Page, key: string) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem("catvinci-settings")!)[key],
    key,
  );
/** The window's own background, as it is painted. */
const isDark = (page: Page) =>
  page.evaluate(
    () => getComputedStyle(document.documentElement).colorScheme === "dark",
  );

for (const system of ["light", "dark"] as const)
  test(`the light and dark key turns a window that follows a ${system} system the other way, and back (#939)`, async ({
    page,
  }) => {
    await openApp(page, { settings: { language: "en" }, colorScheme: system });
    await editor(page).click();
    expect(await isDark(page)).toBe(system === "dark");
    await page.keyboard.press("ControlOrMeta+Shift+d");
    await expect.poll(() => isDark(page)).toBe(system !== "dark");
    await page.keyboard.press("ControlOrMeta+Shift+d");
    await expect.poll(() => isDark(page)).toBe(system === "dark");
    // The key typed nothing.
    await expect(editor(page)).toHaveText("");
  });

test("the reading mode key makes the document read-only, and writable again (#961)", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en" } });
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+Shift+r");
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await page.keyboard.press("ControlOrMeta+Shift+r");
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
});

test("a key saved for another action stays that action's", async ({ page }) => {
  await openApp(page, {
    settings: {
      language: "en",
      viewMode: "rich",
      shortcuts: { toggleSourceMode: "mod+shift+r" },
    },
  });
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+Shift+r");
  await expect(
    page.locator('[data-active-tab="true"] .source-view'),
  ).toBeVisible();
});

test("a theme chosen in View is the window's", async ({ page }) => {
  await openApp(page, { settings: { language: "en" } });
  await emit(page, "menu-theme", "forest");
  await expect.poll(() => saved(page, "themeId")).toBe("forest");
  await expect(page.locator("html")).toHaveAttribute(
    "data-content-theme",
    "forest",
  );
});

test("the page's corner switches the editing view, there in each of the four (#930)", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en" } });
  await pasteMarkdown(page, "# One\n\nSome words");
  const front = page.locator('[data-active-tab="true"]');
  await corner(page).click();
  await pick(page, "Source Mode");
  await expect(front.locator(".source-view")).toBeVisible();
  await corner(page).click();
  await pick(page, "Source and Preview");
  await expect(front.locator(".split-preview")).toBeVisible();
  await corner(page).click();
  await pick(page, "Reading Mode");
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await corner(page).click();
  await pick(page, "Rich text");
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
});

test("another island's corner sets its own document to be read, not the one in use", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en" } });
  await emit(page, "menu-split-right");
  const docs = page.locator(".ProseMirror:visible");
  await expect(docs).toHaveCount(2);
  await docs.nth(1).click();
  await corner(page).first().click();
  await pick(page, "Reading Mode");
  await expect(docs.nth(0)).toHaveAttribute("contenteditable", "false");
  await expect(docs.nth(1)).toHaveAttribute("contenteditable", "true");
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("the document's ⋯ has the editing views, its corner none", async ({
    page,
  }) => {
    await openApp(page, { settings: { language: "en" } });
    await expect(corner(page)).toHaveCount(0);
    await page.locator(".document-menu-button").tap();
    await page.getByRole("menuitem", { name: "Editing view" }).tap();
    await page.getByRole("menuitemradio", { name: "Reading Mode" }).tap();
    await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  });
});

test.describe("in the menu the app draws", () => {
  test.use(TABLET);
  test("View lists the themes, the one in force ticked, and Dark Mode (#646, #939)", async ({
    page,
  }) => {
    await openApp(page, { settings: { language: "en" } });
    const open = async () => {
      await page.getByRole("button", { name: "Menu", exact: true }).tap();
      await page.getByRole("menuitem", { name: "View", exact: true }).tap();
    };
    const row = (name: string) => page.getByRole("menuitemcheckbox", { name });
    await open();
    await page.getByRole("menuitem", { name: "Editor theme" }).tap();
    await expect(row("Default")).toHaveAttribute("aria-checked", "true");
    await row("Forest").tap();
    await expect(page.locator("html")).toHaveAttribute(
      "data-content-theme",
      "forest",
    );
    await open();
    await expect(row("Dark Mode")).toHaveAttribute("aria-checked", "false");
    await row("Dark Mode").tap();
    await expect.poll(() => isDark(page)).toBe(true);
    await open();
    await expect(row("Dark Mode")).toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitem", { name: "Editor theme" }).tap();
    await expect(row("Forest")).toHaveAttribute("aria-checked", "true");
    await expect(row("Default")).toHaveAttribute("aria-checked", "false");
  });
});
