import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// A desktop dialog's height is never in dvh (or svh, lvh): an older WebView2
// drops such declarations and the dialog grows past the window. The e2e
// Chromium can't show that, so the stylesheets are read here.
// Caught: #260 - on a Windows 10 WebView2 older than Chromium 108, Settings
// grew to its content's height, past both edges of the window.

const DIALOG_STYLESHEETS = [
  "panels/settings/SettingsPanel.css",
  "ui/controls/app-dialog.css",
  "editor/images/ImageNameDialog.css",
  "editor/tables/InsertTableDialog.css",
  "shell/onboarding/LanguageWelcome.css",
];

describe("desktop dialogs size themselves without dvh", () => {
  it.each(DIALOG_STYLESHEETS)("%s", (file) => {
    const css = readFileSync(
      fileURLToPath(new URL(`../../src/${file}`, import.meta.url)),
      "utf8",
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/[\d.][dsl]vh\b/);
  });
});
