// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import en from "../../i18n/locales/en";
import { installTestLocalStorage } from "../../dev/test-local-storage";
import { SettingsProvider, useSettings } from "../../prefs/SettingsContext";
import { useTextusAi } from "../../ai/TextusAiSwitch";
import { ModelsPage } from "./ModelsPage";
import { AiOffFence } from "./AiOffFence";
import { pageProps } from "./types";

vi.mock("../sections/image-model", () => ({
  ImageModelSection: () => <div className="settings-row">Images row</div>,
}));
vi.mock("../sections/agent", () => ({
  AgentModelSection: ({ rowLabel }: { rowLabel: string }) => (
    <div className="settings-row">{rowLabel}</div>
  ),
  WritingModelSection: ({ rowLabel }: { rowLabel: string }) => (
    <div className="settings-row">{rowLabel}</div>
  ),
}));
vi.mock("../../ai/provider-catalog", () => ({
  useProviderCatalog: () => [],
}));

beforeAll(installTestLocalStorage);
beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** What the window bar's button is: the same hook, its own press. */
function WindowBarButton() {
  const ai = useTextusAi();
  return <button onClick={ai.toggle}>{ai.on ? "bar: on" : "bar: off"}</button>;
}

function Page() {
  const { settings, setSettings } = useSettings();
  return <ModelsPage {...pageProps({ t: en, settings, setSettings })} />;
}

it("the master switch is Textus AI's setting, in step with the window bar button", () => {
  render(
    <SettingsProvider>
      <WindowBarButton />
      <Page />
    </SettingsProvider>,
  );
  const sw = screen.getByRole("switch", { name: /Textus AI/ });
  expect((sw as HTMLInputElement).checked).toBe(true);
  fireEvent.click(sw);
  expect((sw as HTMLInputElement).checked).toBe(false);
  expect(screen.getByText("bar: off")).toBeTruthy();
  // The bar turns it back on; the switch follows.
  fireEvent.click(screen.getByText("bar: off"));
  expect((sw as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText("bar: on")).toBeTruthy();
});

it("with Textus AI off the model rows still show, dimmed and disabled, the switch alone live", () => {
  render(
    <SettingsProvider>
      <Page />
    </SettingsProvider>,
  );
  const sw = screen.getByRole("switch", { name: /Textus AI/ });
  fireEvent.click(sw);
  const fence =
    document.querySelector<HTMLFieldSetElement>(".settings-ai-off")!;
  expect(fence.disabled).toBe(true);
  expect(fence.textContent).toContain(en.modelUseChat);
  expect(fence.textContent).toContain(en.modelUseWriting);
  expect(sw.closest("fieldset")).toBeNull();
  expect((sw as HTMLInputElement).disabled).toBe(false);
});

it("AiOffFence draws nothing of its own while Textus AI is on, a line and a fieldset when off", () => {
  const { rerender } = render(
    <AiOffFence off={false} t={en}>
      <p>rows</p>
    </AiOffFence>,
  );
  expect(document.querySelector("fieldset")).toBeNull();
  expect(screen.queryByText(en.textusAiOffPage)).toBeNull();
  rerender(
    <AiOffFence off t={en}>
      <p>rows</p>
    </AiOffFence>,
  );
  expect(screen.getByText(en.textusAiOffPage)).toBeTruthy();
  expect(document.querySelector("fieldset")!.disabled).toBe(true);
});
