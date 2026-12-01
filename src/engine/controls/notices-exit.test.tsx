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
        ? [
            {
              finished: new Promise(() => {}),
              playState: "running",
              effect: { getComputedTiming: () => ({ endTime: 120 }) },
            },
          ]
        : [];
    },
  });
  try {
    render(<NoticeHost />);
    const container = document.body;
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

it("a note going leaves its copy where it stood, though the stack shrinks under it", () => {
  vi.useFakeTimers();
  // jsdom lays nothing out: the stack stands on the window's foot at 500,
  // its notes 40 px tall, one under another, so it grows upward.
  const notes = () => [
    ...document.querySelectorAll(".notice:not(.notice-leaving)"),
  ];
  const rect = (top: number, height: number) =>
    ({
      top,
      bottom: top + height,
      left: 0,
      right: 300,
      width: 300,
      height,
    }) as DOMRect;
  const spies = [
    vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        const top = 500 - 40 * notes().length;
        if (this.classList.contains("notice-stack"))
          return rect(top, 500 - top);
        const i = notes().indexOf(this);
        return i < 0 ? rect(0, 0) : rect(top + 40 * i, 40);
      }),
    // As a browser has them: each note's place in the stack it is in.
    vi
      .spyOn(HTMLElement.prototype, "offsetParent", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.closest(".notice-stack") === this
          ? null
          : this.closest(".notice-stack");
      }),
    vi
      .spyOn(HTMLElement.prototype, "offsetTop", "get")
      .mockImplementation(function (this: HTMLElement) {
        return Math.max(0, notes().indexOf(this)) * 40;
      }),
  ];
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    configurable: true,
    value(this: HTMLElement) {
      return this.classList.contains("notice-leaving")
        ? [
            {
              finished: new Promise(() => {}),
              playState: "running",
              effect: { getComputedTiming: () => ({ endTime: 120 }) },
            },
          ]
        : [];
    },
  });
  try {
    render(<NoticeHost />);
    const container = document.body;
    act(() => showNotice("First."));
    act(() => void vi.advanceTimersByTime(1000));
    act(() => showNotice("Second."));
    // The first goes: it stood at 420, the top of a stack then 80 tall,
    // which is now 40 tall from 460.
    act(() => void vi.advanceTimersByTime(3600));
    const leaving = container.querySelector<HTMLElement>(".notice-leaving");
    expect(leaving?.textContent).toContain("First.");
    expect(leaving!.style.top).toBe("-40px");
  } finally {
    // The second goes too: the next test starts with none.
    act(() => void vi.advanceTimersByTime(5000));
    for (const spy of spies) spy.mockRestore();
    delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
    vi.useRealTimers();
  }
});

it("exactly one status while a note shows, none while none does", () => {
  render(<NoticeHost />);
  const container = document.body;
  expect(screen.queryAllByRole("status")).toHaveLength(0);
  act(() => showNotice("Exported."));
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "Exported.",
  );
});
