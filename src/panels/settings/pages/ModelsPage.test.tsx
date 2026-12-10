// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { installTestLocalStorage } from "../../../shell/dev/test-local-storage";
import {
  SettingsProvider,
  useSettings,
} from "../../../platform/prefs/SettingsContext";
import { useTextusAi } from "../../ai/TextusAiSwitch";
import { TablePage } from "./TablePage";
import { AiOffFence } from "./AiOffFence";
import { pageProps } from "./types";

vi.mock("../sections/image-model", () => ({
  ImageModelSection: () => <div className="settings-row">Images row</div>,
}));
vi.mock("../sections/agent", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  AgentModelSection: ({
    rowLabel,
    lead,
  }: {
    rowLabel: string;
    lead: React.ReactNode;
  }) => (
    <div className="settings-row">
      {rowLabel}
      {lead}
    </div>
  ),
  WritingModelSection: ({
    rowLabel,
    lead,
  }: {
    rowLabel: string;
    lead: React.ReactNode;
  }) => (
    <div className="settings-row">
      {rowLabel}
      {lead}
    </div>
  ),
}));
vi.mock("../../ai/provider-catalog", () => ({
  // The catalog as the backend lists it, a local one before a hosted one on
  // purpose: the page orders them itself.
  useProviderCatalog: () => [
    { id: "a", label: "A", local: false, auth: ["api_key"] },
    { id: "ollama", label: "Ollama", local: true, auth: ["api_key"] },
    { id: "b", label: "B", local: false, auth: ["api_key"] },
  ],
}));
vi.mock("../sections/providers-group", () => ({
  ProvidersGroup: () => <section className="providers-stub">Providers</section>,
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
  return (
    <TablePage {...pageProps({ t: en, settings, setSettings })} page="models" />
  );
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

it("holds the three model rows, then the Providers group, below the switch; there is no Providers page", () => {
  render(
    <SettingsProvider>
      <Page />
    </SettingsProvider>,
  );
  const order = [
    screen.getByRole("switch", { name: /Textus AI/ }),
    screen.getByText(en.modelUseChat),
    screen.getByText(en.modelUseWriting),
    screen.getByText("Images row"),
    document.querySelector(".providers-stub")!,
  ];
  order.slice(1).forEach((el, i) => {
    expect(
      order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

it("the provider selects list the local providers after every hosted one", () => {
  render(
    <SettingsProvider>
      <Page />
    </SettingsProvider>,
  );
  // The app's own select: open it, read its options.
  const options = (name: string) => {
    fireEvent.click(screen.getByRole("combobox", { name }));
    const labels = screen.getAllByRole("option").map((o) => o.textContent);
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    return labels;
  };
  expect(options(en.chatProviderLabel)).toEqual(["A", "B", "Ollama"]);
  cleanup();
  render(
    <SettingsProvider>
      <Page />
    </SettingsProvider>,
  );
  expect(options(en.writingProviderLabel)).toEqual([
    en.followChatProvider,
    "A",
    "B",
    "Ollama",
  ]);
});
