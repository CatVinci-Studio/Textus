// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("../motion/motion", async (real) => ({
  ...(await real<typeof import("../motion/motion")>()),
  motionAllowed: () => true,
  animate: () => null,
  duration: () => 120,
}));
const { NoticeHost, showNotice } = await import("./notices");

it("a note going sinks out where it was rather than vanishing", () => {
  vi.useFakeTimers();
  // Its copy's exit runs, as a browser's stylesheet would play it.
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    configurable: true,
    value(this: HTMLElement) {
      return this.classList.contains("notice-leaving")
        ? [{ finished: new Promise(() => {}) }]
        : [];
    },
  });
  try {
    const { container } = render(<NoticeHost />);
    act(() => showNotice("Saved a copy."));
    act(() => void vi.advanceTimersByTime(5000));
    const leaving = container.querySelector(".notice-leaving");
    expect(leaving?.textContent).toContain("Saved a copy.");
    expect(leaving?.getAttribute("aria-hidden")).toBe("true");
  } finally {
    delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
    vi.useRealTimers();
  }
});
