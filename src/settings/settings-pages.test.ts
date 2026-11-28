import { describe, expect, it, vi } from "vitest";
import en from "../i18n/locales/en";

// Textus AI is there and the device is a desktop: every page is listed.
vi.mock("../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hasTextusAi: true,
  isMobileApp: false,
  canExportPdf: true,
  canExportWithPandoc: true,
}));
vi.mock("../platform/phone-layout", () => ({ isPhoneLayout: () => false }));

const { settingsPage, settingsPages } = await import("./settings-pages");

describe("settings pages", () => {
  it("lists Models, Providers, Chat & writing, Memory & projects, Skills, External tools under Textus AI", () => {
    const ai = settingsPages().filter((p) => p.group === "ai");
    expect(ai.map((p) => p.id)).toEqual([
      "models",
      "providers",
      "chat",
      "memory",
      "skills",
      "mcp",
    ]);
    expect(settingsPage("memory")?.label(en)).toBe("Memory & projects");
    expect(settingsPage("skills")?.label(en)).toBe("Skills");
    // The deep link `providers` is the Providers page; Models is its own.
    expect(settingsPage("providers")?.label(en)).toBe("Providers");
    expect(settingsPage("models")?.label(en)).toBe("Models");
  });

  it("lists Themes right under Appearance, always in view", () => {
    const ids = settingsPages().map((p) => p.id);
    expect(ids.indexOf("look-themes")).toBe(ids.indexOf("look-basic") + 1);
    expect(settingsPage("look-themes")?.under).toBe("look-basic");
    expect(settingsPage("look-themes")?.group).toBeUndefined();
    expect(settingsPage("look-themes")?.label(en)).toBe("Themes");
  });

  it("has a name for every page in every language", async () => {
    const { LANGS, loadLocale, resolveStrings } =
      await import("../i18n/strings");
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
