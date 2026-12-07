// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { TablePage } from "./TablePage";
import type { SettingsPageProps } from "./types";

const AppearancePage = (props: SettingsPageProps) => (
  <TablePage {...props} page="look-basic" />
);

import { standIn } from "../../../platform/utils/stand-in";

vi.mock("../../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  canUseWindows: true,
}));
vi.mock("../../../platform/prefs/SettingsContext", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSettings: () => ({
    settings: { theme: "light", themeId: "default", userThemes: [] },
    setSettings: () => {},
    t: en,
  }),
}));
// The rows' own controls are not under test; the page's groups are.
vi.mock("../sections/interface-size", () => ({
  InterfaceSizeRow: () => <div className="settings-row">Interface size</div>,
  SidebarTextRow: () => <div className="settings-row">Sidebar text</div>,
}));
vi.mock("../sections/text-font", () => ({
  DocTextFold: () => <div className="settings-row">Body text</div>,
}));
vi.mock("../../plugins/contributions/file-icon-themes", () => ({
  useFileIconThemes: () => [],
}));

afterEach(cleanup);

function draw(openPage = vi.fn()) {
  render(
    <AppearancePage
      {...standIn<SettingsPageProps>({
        t: en,
        settings: {
          contentWidth: "auto",
          layout: "islands",
          firstLineIndent: false,
          activityRail: true,
          titleRowShown: true,
          plainFrame: false,
          smoothCaret: true,
        },
        setSettings: () => {},
        openPage,
      })}
    />,
  );
  return openPage;
}

it("has Theme and size, Text and Window, and no theme store", () => {
  draw();
  const titles = [...document.querySelectorAll(".settings-group-title")].map(
    (el) => el.textContent,
  );
  expect(titles).toEqual(["Theme and size", "Text", "Window"]);
  expect(document.querySelector(".theme-gallery-item")).toBeNull();
  expect(screen.queryByText(en.extensionsThemesInstalled)).toBeNull();
  // The look of earlier versions stays.
  expect(screen.getByText(en.classicLookLabel)).toBeTruthy();
});

it("links to the Themes page beside the theme picker", () => {
  const openPage = draw();
  fireEvent.click(screen.getByText(en.themesBrowseLink));
  expect(openPage).toHaveBeenCalledWith("look-themes");
});
