// @vitest-environment jsdom
import { act, render, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NoticeHost } from "../../../ui/controls/notices";
import { useAiActions } from "./useAiActions";
import type { Settings } from "../../../platform/prefs/SettingsContext";
import type { Strings } from "../../../platform/i18n/strings";
import { standIn } from "../../../platform/utils/stand-in";

let finish: () => void = () => {};
vi.mock("./ghost-text-plugin", () => ({
  triggerGhostTextNow: () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
}));

it("clears the working note once the continuation is in", async () => {
  render(<NoticeHost />);
  // Notes are drawn in the window's toast layer, on <body>.
  const container = document.body;
  const settings = standIn<Settings>({
    completionTone: "",
    writingModels: {},
    language: "en",
  });
  const t = { aiWorkingCompletion: "Writing a continuation…" } as Strings;
  const { result } = renderHook(() =>
    useAiActions(
      (fn) => fn({ get: () => ({}) } as never),
      () => settings,
      () => t,
      () => {},
    ),
  );
  act(() => result.current.triggerCompletion());
  expect(container.textContent).toContain("Writing a continuation…");
  await act(async () => finish());
  expect(container.textContent).not.toContain("Writing a continuation…");
});
