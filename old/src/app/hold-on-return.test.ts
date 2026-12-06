// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

const focusChanged = vi.hoisted(() => ({
  send: null as null | ((e: { payload: boolean }) => void),
}));
const guard = vi.hoisted(() => vi.fn());
vi.mock("../platform/this-window", () => ({
  thisWindow: () => ({
    onFocusChanged: (handler: (e: { payload: boolean }) => void) => {
      focusChanged.send = handler;
      return Promise.resolve(() => {});
    },
  }),
}));
vi.mock("../engine/scroll/scroll-owner", () => ({
  ownerOf: () => ({ guard }),
}));

import { holdOnReturn } from "./hold-on-return";

afterEach(() => {
  document.body.innerHTML = "";
  guard.mockClear();
});

it("holds the page from the page's own focus coming back, before the window says so", () => {
  const page = document.createElement("div");
  page.className = "page";
  Object.defineProperty(page, "clientHeight", { value: 500 });
  page.scrollTop = 0;
  document.body.append(page);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const stop = holdOnReturn(".page");
  // A frame's focus moving is no leaving, and no return.
  window.dispatchEvent(new FocusEvent("focus"));
  expect(guard).not.toHaveBeenCalled();
  focusChanged.send!({ payload: false });
  window.dispatchEvent(new FocusEvent("focus"));
  expect(guard).toHaveBeenCalledTimes(1);
  // The window's own word, later, holds nothing twice.
  focusChanged.send!({ payload: true });
  expect(guard).toHaveBeenCalledTimes(1);
  stop();
});
