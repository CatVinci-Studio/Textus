import { describe, expect, it, vi } from "vitest";
import en from "../../platform/i18n/locales/en";

// Textus AI is there and the device is a desktop: every page is listed.
vi.mock("../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hasTextusAi: true,
  isMobileApp: false,
  canExportPdf: true,
  canExportWithPandoc: true,
}));
vi.mock("../../platform/phone-layout", () => ({ isPhoneLayout: () => false }));

const {
  SETTINGS_GROUPS,
  pageTrail,
  settingsPage,
  settingsPages,
  settingsSections,
} = await import("./settings-pages");

describe("settings pages", () => {
  it("lists Models, Chat & writing, Memory & projects, Skills, External tools under Textus AI", () => {
    const ai = settingsPages().filter((p) => p.group === "ai");
    expect(ai.map((p) => p.id)).toEqual([
      "models",
      "chat",
      "memory",
      "skills",
      "mcp",
    ]);
    expect(settingsPage("memory")?.label(en)).toBe("Memory & projects");
    expect(settingsPage("skills")?.label(en)).toBe("Skills");
    // Providers is a group of Models, not a page.
    expect(settingsPage("providers")).toBeUndefined();
    expect(settingsPage("models")?.label(en)).toBe("Models");
  });

  it("lists Appearance as a folding group of two pages, Interface and text and Themes, like Editing", () => {
    const pages = settingsPages();
    const look = pages.filter((p) => p.group === "look");
    expect(look.map((p) => p.id)).toEqual(["look-basic", "look-themes"]);
    expect(look.map((p) => p.label(en))).toEqual([
      "Interface and text",
      "Themes",
    ]);
    expect(SETTINGS_GROUPS.look.label(en)).toBe("Appearance");
    // Right after Common, before Editing; Appearance has no page of its own.
    const ids = pages.map((p) => p.id);
    expect(ids.slice(0, 5)).toEqual([
      "common",
      "look-basic",
      "look-themes",
      "edit-text",
      "shortcuts",
    ]);
    expect(pages.every((p) => p.label(en) !== "Appearance")).toBe(true);
    // One way to nest: the group; nothing is "under" another page.
    expect(pages.some((p) => "under" in p)).toBe(false);
  });

  it("names a page's place as its group's name, then its own", () => {
    expect(pageTrail(settingsPage("look-basic")!, en)).toBe(
      "Appearance › Interface and text",
    );
    expect(pageTrail(settingsPage("look-themes")!, en)).toBe(
      "Appearance › Themes",
    );
    expect(pageTrail(settingsPage("general")!, en)).toBe("Files › General");
    expect(pageTrail(settingsPage("common")!, en)).toBe("Common");
  });

  it("lists a phone's pages in runs: each group's together, the pages between them in theirs", () => {
    const sections = settingsSections(settingsPages()).map((s) => ({
      group: s.group,
      ids: s.pages.map((p) => p.id),
    }));
    expect(sections).toEqual([
      { group: undefined, ids: ["common"] },
      { group: "look", ids: ["look-basic", "look-themes"] },
      { group: "edit", ids: ["edit-text", "shortcuts"] },
      { group: "files", ids: ["general", "edit-img", "edit-export"] },
      { group: "ai", ids: ["models", "chat", "memory", "skills", "mcp"] },
      { group: "advanced", ids: ["system", "privacy", "about"] },
    ]);
  });

  it("has a name for every page in every language", async () => {
    const { LANGS, loadLocale, resolveStrings } =
      await import("../../platform/i18n/strings");
    for (const lang of LANGS) {
      await loadLocale(lang);
      for (const page of settingsPages())
        expect(
          page.label(resolveStrings(lang)),
          `${lang} ${page.id}`,
        ).toBeTruthy();
    }
  });
});
