// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { ProvidersGroup } from "./ProvidersGroup";
import {
  resolveSettingsPage,
  showProvider,
} from "../../../ui/registry/settings-nav";
import { pageProps, type SettingsPageProps } from "./types";

const entry = (id: string) => ({
  id,
  label: id.toUpperCase(),
  auth: ["api_key"],
  keyOptional: false,
  local: false,
  knownModels: [],
});
const localEntry = (id: string) => ({
  ...entry(id),
  keyOptional: true,
  local: true,
});
const state = vi.hoisted(() => ({
  connected: {} as Record<string, { oauth: boolean; apiKey: boolean }>,
}));

vi.mock("../../ai/provider-catalog", () => ({
  useProviderCatalog: () => [
    entry("a"),
    localEntry("ollama"),
    entry("b"),
    entry("c"),
  ],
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

const scrolled = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  scrolled.mockClear();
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
  const view = render(<ProvidersGroup {...props} />);
  return { view, props, setSettings };
}

it("lists connected hosted providers first, each with its state, then the local one, custom endpoints last", () => {
  state.connected = {
    c: { oauth: true, apiKey: false },
    b: { oauth: false, apiKey: true },
    // A local provider with a saved key still comes after every hosted one.
    ollama: { oauth: false, apiKey: true },
  };
  draw();
  const items = [...document.querySelectorAll(".providers-item")].map(
    (el) => el.textContent,
  );
  expect(items).toEqual([
    `B${en.providerStateKey}`,
    `C${en.providerStateOauth}`,
    `A${en.providerStateNone}`,
    "OLLAMA",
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
  render(<ProvidersGroup {...props} />);
  expect(screen.getByText("detail of c")).toBeTruthy();
});

it("the deep link `providers` is Models, its group scrolled into view; Connect… selects the provider on that same page", () => {
  const { container } = render(
    <ProvidersGroup
      {...pageProps({
        t: en,
        settings: { aiProvider: "a" } as never,
        setSettings: vi.fn(),
      })}
    />,
  );
  // The deep link: the window shows Models, nothing is selected.
  let shown = "";
  act(() => {
    shown = resolveSettingsPage("providers");
  });
  expect(shown).toBe("models");
  expect(scrolled).toHaveBeenCalledTimes(1);
  expect(screen.getByText("detail of a")).toBeTruthy();
  // Connect… asks for the provider, then for the page, as a click does.
  const seen: string[] = [];
  const listen = (e: Event) => {
    const page = (e as CustomEvent<{ page: string }>).detail.page;
    seen.push(resolveSettingsPage(page));
  };
  window.addEventListener("textus:open-settings-page", listen);
  act(() => showProvider("b"));
  window.removeEventListener("textus:open-settings-page", listen);
  expect(seen).toEqual(["models"]);
  expect(scrolled).toHaveBeenCalledTimes(2);
  expect(screen.getByText("detail of b")).toBeTruthy();
  expect(container.querySelector(".settings-group-title")?.textContent).toBe(
    en.providersGroup,
  );
});

it("offers Use for chat once a provider other than the chat's is connected", () => {
  const { view, props, setSettings } = draw();
  fireEvent.click(screen.getByText("B", { selector: ".providers-item-name" }));
  expect(screen.queryByText(en.providerUseForChat)).toBeNull();
  state.connected = { b: { oauth: false, apiKey: true } };
  view.rerender(<ProvidersGroup {...props} />);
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
  fireEvent.click(screen.getByRole("button", { name: en.providersGroup }));
  expect(document.querySelector(".providers-list")).toBeTruthy();
});
