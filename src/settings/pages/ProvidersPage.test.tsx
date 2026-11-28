// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../i18n/locales/en";
import { ProvidersPage } from "./ProvidersPage";
import { showProvider } from "../provider-target";
import { pageProps, type SettingsPageProps } from "./types";

const entry = (id: string) => ({
  id,
  label: id.toUpperCase(),
  auth: ["api_key"],
  keyOptional: false,
  knownModels: [],
});
const state = vi.hoisted(() => ({
  connected: {} as Record<string, { oauth: boolean; apiKey: boolean }>,
}));

vi.mock("../../ai/provider-catalog", () => ({
  useProviderCatalog: () => ["a", "b", "c"].map(entry),
}));
vi.mock("../../ai/provider-logos/ProviderLogo", () => ({
  ProviderLogo: () => null,
}));
vi.mock("../sections/provider-connection", () => ({
  useSettingsConnected: () => ({
    connected: state.connected,
    refreshConnected: () => {},
  }),
}));
vi.mock("../sections/provider-auth", () => ({
  ProviderAuthPanel: ({ entry }: { entry: { id: string } }) => (
    <div>detail of {entry.id}</div>
  ),
}));
vi.mock("../sections/custom-provider", () => ({
  CustomProviderPanel: () => <div>custom form</div>,
}));
vi.mock("../sections/agent", () => ({
  ModelListRow: () => null,
  useModelListShown: () => false,
}));
vi.mock("../../ai/custom-endpoints", () => ({
  isCustomEntry: () => false,
  useCustomEndpoints: () => [],
}));

afterEach(() => {
  cleanup();
  state.connected = {};
});

function draw(extra: Partial<SettingsPageProps> = {}, setSettings = vi.fn()) {
  const props = pageProps({
    t: en,
    settings: { aiProvider: "a" } as SettingsPageProps["settings"],
    setSettings,
    ...extra,
  });
  const view = render(<ProvidersPage {...props} />);
  return { view, props, setSettings };
}

it("lists connected providers first, each with its state, custom endpoints last", () => {
  state.connected = {
    c: { oauth: true, apiKey: false },
    b: { oauth: false, apiKey: true },
  };
  draw();
  const items = [...document.querySelectorAll(".providers-item")].map(
    (el) => el.textContent,
  );
  expect(items).toEqual([
    `B${en.providerStateKey}`,
    `C${en.providerStateOauth}`,
    `A${en.providerStateNone}`,
    en.customEndpointAdd,
  ]);
});

it("opens at the provider Connect… named, mounted already or not", () => {
  const { view, props } = draw();
  expect(screen.getByText("detail of a")).toBeTruthy();
  act(() => showProvider("b"));
  expect(screen.getByText("detail of b")).toBeTruthy();
  view.unmount();
  // Asked before the page exists: it lands there when it mounts.
  act(() => showProvider("c"));
  render(<ProvidersPage {...props} />);
  expect(screen.getByText("detail of c")).toBeTruthy();
});

it("Connect… goes through the page id `providers`", () => {
  const seen: string[] = [];
  const listen = (e: Event) =>
    seen.push((e as CustomEvent<{ page: string }>).detail.page);
  window.addEventListener("textus:open-settings-page", listen);
  showProvider("b");
  window.removeEventListener("textus:open-settings-page", listen);
  expect(seen).toEqual(["providers"]);
});

it("offers Use for chat once a provider other than the chat's is connected", () => {
  const { view, props, setSettings } = draw();
  fireEvent.click(screen.getByText("B", { selector: ".providers-item-name" }));
  expect(screen.queryByText(en.providerUseForChat)).toBeNull();
  state.connected = { b: { oauth: false, apiKey: true } };
  view.rerender(<ProvidersPage {...props} />);
  fireEvent.click(screen.getByText(en.providerUseForChat));
  expect(setSettings).toHaveBeenCalledWith({ aiProvider: "b" });
});

it("on a phone shows the list, then the detail with a way back", () => {
  draw({ phone: true });
  expect(document.querySelector(".providers-list")).toBeTruthy();
  expect(screen.queryByText(/detail of/)).toBeNull();
  fireEvent.click(screen.getByText("B", { selector: ".providers-item-name" }));
  expect(document.querySelector(".providers-list")).toBeNull();
  expect(screen.getByText("detail of b")).toBeTruthy();
  fireEvent.click(screen.getByText(en.providersGroup));
  expect(document.querySelector(".providers-list")).toBeTruthy();
});
