// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { harvestPage, matchEntries } from "../settings-search";
import { pageComponent } from "../builtin-pages";
import { settingsPage } from "../settings-pages";
import { pageProps } from "./types";

vi.mock("../../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hasTextusAi: true,
  isMobileApp: false,
  canPickFolder: true,
  canRevealInFileManager: true,
}));
vi.mock("../../../platform/prefs/SettingsContext", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSettings: () => ({ settings: { language: "en" }, t: en }),
}));
vi.mock("../../../ui/registry/inline-sources", () => ({
  TEXTUS_SOURCE: "textus",
  useInlineSources: () => [],
}));
vi.mock("../sections/search-service", () => ({
  useSearchServiceStatus: () => null,
  SearchServiceSection: () => null,
}));
vi.mock("../sections/skills", () => ({
  WritingConventionsRow: () => (
    <div className="settings-row">
      <div className="settings-row-label">
        <span>Writing conventions</span>
      </div>
    </div>
  ),
}));

afterEach(cleanup);

it("with Textus AI off a Textus AI page still draws its rows, dimmed, and the search reads them", () => {
  const page = settingsPage("chat")!;
  const Page = pageComponent(page);
  render(
    <Page
      {...pageProps({
        t: en,
        settings: {
          textusAi: false,
          enableAskAi: true,
          enableCompletion: true,
          enableGrammarCheck: true,
          completionSource: "textus",
          completionTone: "auto",
          grammarStrictness: "standard",
          aiChangeMode: "revision",
          revisionDisplay: "inline",
          researchSubHelpers: true,
          researchCheckClaims: true,
          language: "en",
        } as never,
        setSettings: () => {},
      })}
    />,
  );
  const fence =
    document.querySelector<HTMLFieldSetElement>(".settings-ai-off")!;
  expect(fence.disabled).toBe(true);
  expect(document.body.textContent).toContain(en.textusAiOffPage);
  const entries = harvestPage(document.body, "chat");
  expect(
    matchEntries(entries, en.aiCompletionLabel).map((m) => m.entry.group),
  ).toContain(en.writingFeaturesLabel);
  expect(entries.some((e) => e.group === en.researchGroup)).toBe(true);
});
