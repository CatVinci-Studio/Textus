// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { useShareTextus } from "./about";

afterEach(() => {
  delete (navigator as { share?: unknown }).share;
});

function Share() {
  const { copied, share } = useShareTextus(en);
  return <button onClick={share}>{copied ? "copied" : "share"}</button>;
}

it("passes Textus on: copies the words where there is no share sheet", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.assign(navigator, { clipboard: { writeText } });
  render(<Share />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "share" }));
  });
  expect(writeText).toHaveBeenCalledWith(en.aboutShareText);
  expect(screen.getByRole("button", { name: "copied" })).toBeTruthy();
});

it("opens the system's share sheet where there is one", async () => {
  const share = vi.fn(() => Promise.resolve());
  Object.assign(navigator, { share });
  render(<Share />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "share" }));
  });
  expect(share).toHaveBeenCalledWith({ text: en.aboutShareText });
});
