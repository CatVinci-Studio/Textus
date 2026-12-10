// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { TablePage } from "../pages/TablePage";
import { pageProps } from "../pages/types";
import { DEFAULT_SETTINGS } from "../../../platform/prefs/settings-table";

vi.mock("../../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hasTextusAi: true,
  isDesktopApp: true,
}));
vi.mock("../../../platform/prefs/SettingsContext", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSettings: () => ({
    settings: { enableChatHistory: true },
    setSettings: () => {},
  }),
}));
vi.mock("../../ai/chat/chat-history", () => ({
  clearAllConversations: vi.fn(),
}));
vi.mock("./settings-file", () => ({
  SettingsFileSection: () => <div className="settings-row">Settings file</div>,
}));

afterEach(cleanup);

it("has two groups: Chat History (switch, clear) and Data (drafts, settings file), and no draft switches", () => {
  const { container } = render(
    <TablePage
      {...pageProps({
        t: en,
        settings: DEFAULT_SETTINGS,
        setSettings: () => {},
      })}
      page="privacy"
    />,
  );
  const groups = [...container.querySelectorAll(".settings-group")].map((g) => [
    g.getAttribute("aria-label"),
    [...g.querySelectorAll(".settings-row")].map((r) =>
      r.textContent?.replace(/Clear$/, "").trim(),
    ),
  ]);
  expect(groups).toEqual([
    [
      en.privacyChatHistoryLabel,
      [en.privacyChatHistoryToggle, en.privacyClearChatHistory],
    ],
    [en.privacyDataLabel, [en.privacyClearDrafts, "Settings file"]],
  ]);
  expect(container.textContent).not.toContain(en.privacyDraftRecoveryToggle);
});
