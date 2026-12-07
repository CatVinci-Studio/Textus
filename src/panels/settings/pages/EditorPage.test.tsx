// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { TablePage } from "./TablePage";
import type { SettingsPageProps } from "./types";

const EditTextPage = (props: SettingsPageProps) => (
  <TablePage {...props} page="edit-text" />
);
const EditExportPage = (props: SettingsPageProps) => (
  <TablePage {...props} page="edit-export" />
);

import { standIn } from "../../../platform/utils/stand-in";

const platform = vi.hoisted(() => ({ name: "macos" }));
vi.mock("../../../platform/window-chrome", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  platformName: () => platform.name,
}));
vi.mock("../../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  canExportPdf: true,
  canExportWithPandoc: false,
  isMobileApp: false,
}));
vi.mock("../../../platform/prefs/SettingsContext", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSettings: () => ({ settings: { language: "en" }, t: en }),
}));

afterEach(cleanup);

const props = (settings: Record<string, unknown> = {}) =>
  standIn<SettingsPageProps>({
    t: en,
    settings: {
      formatBar: true,
      formatBarSide: "top",
      embedDisplay: "expand",
      colorSwatches: "off",
      singleTilde: "subscript",
      singleNewline: "join",
      diagramEngine: "mermaid",
      enableMermaid: true,
      pdfPaper: "a4",
      pdfMargin: "normal",
      pdfTextScale: 1,
      ...settings,
    },
    setSettings: () => {},
  });

it("Document has Typing, Display, Tools and one Advanced fold, in that order", () => {
  render(<EditTextPage {...props()} />);
  const titles = [
    ...document.querySelectorAll(
      ".settings-group-title, .settings-advanced > summary",
    ),
  ].map((el) => el.textContent);
  expect(titles).toEqual([
    en.settingsMdTypingGroup,
    en.settingsMdDisplayGroup,
    en.settingsToolsGroup,
    en.agentAdvancedGroupLabel,
  ]);
  // A row is named by its control (a "?" help text is part of its label's
  // text, not of its name).
  const rows = (selector: string) =>
    [...document.querySelectorAll(selector)].map((r) =>
      r.querySelector(".settings-row-label")?.firstChild?.textContent?.trim(),
    );
  expect(rows(".settings-advanced .settings-row")).toEqual([
    en.singleTildeLabel,
    en.singleNewlineLabel,
    en.plainTextMenuLabel,
    en.diagramEngineLabel,
  ]);
  expect(document.querySelector(".settings-advanced details")).toBeNull();
  // Smooth caret is a typing preference now, with the other typing rows.
  expect(
    document
      .querySelector('[aria-label="Typing"]')!
      .textContent?.includes(en.smoothCaretLabel),
  ).toBe(true);
});

it("has no row for the editing view or Typewriter Mode: they are the window's state", () => {
  render(<EditTextPage {...props()} />);
  expect(screen.queryByText(en.viewModeLabel)).toBeNull();
  expect(screen.queryByText(en.menuToggleTypewriterMode)).toBeNull();
});

it("shows the PDF light-colours row on a Mac only, never on iOS", () => {
  platform.name = "macos";
  render(<EditExportPage {...props()} />);
  expect(screen.getByText(en.pdfLightColorsLabel)).toBeTruthy();
  cleanup();
  for (const other of ["ios", "windows", "linux", "android"]) {
    platform.name = other;
    render(<EditExportPage {...props()} />);
    expect(screen.queryByText(en.pdfLightColorsLabel), other).toBeNull();
    cleanup();
  }
});
