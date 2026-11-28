// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../motion/motion", async (real) => ({
  ...(await real<typeof import("../motion/motion")>()),
  motionAllowed: () => true,
  animate: () => null,
  duration: () => 120,
}));
const { NoticeHost, showNotice } = await import("./notices");

afterEach(cleanup);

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
    expect((leaving as HTMLElement).inert).toBe(true);
    // Going, it is no live status: nothing is announced again, and the
    // window holds no empty status for its next note.
    expect(screen.queryAllByRole("status")).toHaveLength(0);
  } finally {
    delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
    vi.useRealTimers();
  }
});

it("exactly one status while a note shows, none while none does", () => {
  const { container } = render(<NoticeHost />);
  expect(screen.queryAllByRole("status")).toHaveLength(0);
  act(() => showNotice("Exported."));
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "Exported.",
  );
});
