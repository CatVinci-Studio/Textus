// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { Connect } from "./connect";
import { SettingsIndexing } from "../indexing";
import { useProviderAsk } from "../../../ui/registry/provider-target";

const state = vi.hoisted(() => ({
  connected: {} as Record<string, { oauth: boolean; apiKey: boolean }>,
}));
vi.mock("../../ai/provider-catalog", () => ({
  useProviderCatalog: () => [
    { id: "openai", keyOptional: false, auth: ["api_key"] },
  ],
}));
vi.mock("../../ai/provider-connection", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useConnectedProviders: () => ({ connected: state.connected }),
}));

afterEach(() => {
  cleanup();
  state.connected = {};
});

function Target() {
  const [ask] = useProviderAsk();
  return <output>{ask?.provider}</output>;
}

it("offers Connect… while the provider isn't connected, and asks the Providers group for that one", () => {
  render(
    <>
      <Connect t={en} provider="openai" />
      <Target />
    </>,
  );
  fireEvent.click(screen.getByText(en.modelConnect));
  expect(document.querySelector("output")!.textContent).toBe("openai");
});

it("says nothing once connected, nor while the page is only read for the search", () => {
  state.connected = { openai: { oauth: false, apiKey: true } };
  render(<Connect t={en} provider="openai" />);
  expect(screen.queryByText(en.modelConnect)).toBeNull();
  cleanup();
  state.connected = {};
  render(
    <SettingsIndexing.Provider value>
      <Connect t={en} provider="openai" />
    </SettingsIndexing.Provider>,
  );
  expect(screen.queryByText(en.modelConnect)).toBeNull();
});
