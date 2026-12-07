// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useCloseOnOutsideClick } from "./useCloseOnOutsideClick";

function Probe({ onClose }: { onClose: () => void }) {
  useCloseOnOutsideClick(onClose, true, true, ".note");
  return (
    <div>
      <div className="note">note</div>
      <div className="away">away</div>
    </div>
  );
}

it("closes on a press outside the elements named inside, and on Escape unless composing", async () => {
  const onClose = vi.fn();
  const { container } = render(<Probe onClose={onClose} />);
  await act(() => new Promise((r) => setTimeout(r, 0)));
  const press = (el: Element) =>
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  press(container.querySelector(".note")!);
  expect(onClose).not.toHaveBeenCalled();
  press(container.querySelector(".away")!);
  expect(onClose).toHaveBeenCalledTimes(1);
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", isComposing: true }),
  );
  expect(onClose).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("closes only the innermost overlay on one Escape", () => {
  const under = vi.fn();
  const over = vi.fn();
  const { unmount } = render(<Probe onClose={under} />);
  const top = render(<Probe onClose={over} />);
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(over).toHaveBeenCalledTimes(1);
  expect(under).not.toHaveBeenCalled();
  top.unmount();
  unmount();
});

it("swallows the click of a finger's tap that closed it, and none once that press became a scroll", async () => {
  vi.useFakeTimers();
  try {
    const onClose = vi.fn();
    const { container } = render(<Probe onClose={onClose} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    const away = container.querySelector(".away")!;
    const finger = new MouseEvent("pointerdown", { bubbles: true });
    Object.assign(finger, { pointerType: "touch" });
    away.dispatchEvent(finger);
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(0));
    // The press scrolled instead: it is cancelled, and makes no click.
    window.dispatchEvent(new Event("pointercancel"));
    // A click soon after is the next one's, and reaches what it is on.
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    away.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
