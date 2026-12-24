// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { plugins } from "../../../platform/ipc";
import { resolveStrings } from "../../../platform/i18n/strings";
import { PluginChanges } from "./PluginChanges";

vi.mock("../../../platform/ipc", async (actual) => ({
  ...(await actual<object>()),
  plugins: { catalogReadme: vi.fn() },
}));
vi.mock("../../../editor/EditorPreview", () => ({
  EditorPreview: ({ markdown }: { markdown: string }) => <p>{markdown}</p>,
}));

const t = resolveStrings("en");
const show = () =>
  render(<PluginChanges id="a.vim" installed="0.3.0" offered="0.3.2" t={t} />);
beforeEach(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

it("shows what changed since the installed version, under the new one's", async () => {
  vi.mocked(plugins.catalogReadme).mockResolvedValue(
    "# Vim\n\n## Changes\n\n- **0.3.2** - New logo.\n- **0.3.0** - Old news.\n",
  );
  show();
  expect(await screen.findByText(/New logo/)).toBeTruthy();
  expect(screen.queryByText(/Old news/)).toBeNull();
  expect(screen.getByRole("heading").textContent).toContain("0.3.2");
});

it("says a plugin lists no changes, whether its README has none or it has no README", async () => {
  for (const readme of ["# Mine\n\nDoes things.\n", null]) {
    vi.mocked(plugins.catalogReadme).mockResolvedValue(readme);
    show();
    expect(await screen.findByText(t.pluginChangesNone)).toBeTruthy();
    cleanup();
  }
});

it("says the changes couldn't be loaded when offline, not that there are none", async () => {
  vi.mocked(plugins.catalogReadme).mockRejectedValue("Couldn't reach it");
  show();
  expect(await screen.findByText(t.pluginChangesFailed)).toBeTruthy();
  expect(screen.queryByText(t.pluginChangesNone)).toBeNull();
});
