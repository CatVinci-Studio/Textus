// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../platform/i18n/locales/en";
import { DocumentList } from "./DocumentList";
import { back } from "./back";
import { layerOf } from "../../ui/tokens/layers";
import { resetKeyRouterForTests } from "../../platform/utils/keys/key-router";

vi.mock("../../platform/prefs/SettingsContext", () => ({
  useSettings: () => ({ t: en, settings: { language: "en" } }),
}));
vi.mock("../../editor/document/ios-recents", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recentIOSDocuments: () => Promise.resolve([]),
  inIOSDocuments: () => Promise.resolve(true),
}));

afterEach(() => {
  cleanup();
  resetKeyRouterForTests();
});

it("is a page in the window's page layer, over the app, and Back closes it", async () => {
  const onClose = vi.fn();
  const { getByRole } = render(
    <DocumentList
      activePath=""
      onClose={onClose}
      onOpen={() => {}}
      onRenamed={() => {}}
      onDeleted={() => {}}
      onOpenOther={() => {}}
    />,
  );
  await act(async () => {});
  expect(layerOf(getByRole("dialog"))).toBe("page");
  expect(back()).toBe(true);
  expect(onClose).toHaveBeenCalledTimes(1);
});
