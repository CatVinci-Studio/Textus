// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PointerEvent, TouchEvent } from "react";
import { useLongPress } from "./useLongPress";
import { standIn } from "../../platform/utils/stand-in";
import { HOLD_MS } from "../../platform/utils/timing";

const finger = (x: number, y: number) =>
  standIn<PointerEvent>({
    pointerType: "touch",
    clientX: x,
    clientY: y,
    nativeEvent: new MouseEvent("pointerdown", { clientX: x, clientY: y }),
  });

const move = (x: number, y: number) =>
  window.dispatchEvent(
    new MouseEvent("pointermove", { clientX: x, clientY: y }),
  );

describe("useLongPress", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hands a held finger's point to onHold and swallows the click after it", () => {
    const onHold = vi.fn();
    const { result } = renderHook(() => useLongPress(onHold));
    act(() => result.current.handlers.onPointerDown(finger(40, 120)));
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(onHold).toHaveBeenCalledWith({ x: 40, y: 120 });
    expect(result.current.at).toBeNull();
    expect(result.current.consumeClick()).toBe(true);
    expect(result.current.consumeClick()).toBe(false);

    // A lift it can cancel sends no tap, whose mousedown would close what
    // the hold opened; the next click is then a click.
    act(() => result.current.handlers.onPointerDown(finger(40, 120)));
    act(() => vi.advanceTimersByTime(HOLD_MS));
    const lift = { cancelable: true, preventDefault: vi.fn() };
    act(() => result.current.handlers.onTouchEnd(standIn<TouchEvent>(lift)));
    expect(lift.preventDefault).toHaveBeenCalled();
    expect(result.current.consumeClick()).toBe(false);

    // A hold the system takes back sends no click: the next tap, on a row
    // that has no hold of its own, is still a tap.
    act(() => result.current.handlers.onPointerDown(finger(40, 120)));
    act(() => vi.advanceTimersByTime(HOLD_MS));
    act(() => result.current.handlers.onTouchCancel());
    expect(result.current.consumeClick()).toBe(false);
  });

  it("is the same hold as a lift: not yet just short of HOLD_MS", () => {
    const onHold = vi.fn();
    const { result } = renderHook(() => useLongPress(onHold));
    act(() => result.current.handlers.onPointerDown(finger(40, 120)));
    act(() => vi.advanceTimersByTime(HOLD_MS - 1));
    expect(onHold).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onHold).toHaveBeenCalledOnce();
  });

  it("lets a finger that moves away scroll, not hold", () => {
    const onHold = vi.fn();
    const { result } = renderHook(() => useLongPress(onHold));
    act(() => result.current.handlers.onPointerDown(finger(40, 120)));
    act(() => move(40, 160));
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(onHold).not.toHaveBeenCalled();
    expect(result.current.consumeClick()).toBe(false);
  });

  it("leaves a mouse's press to its contextmenu", () => {
    const onHold = vi.fn();
    const { result } = renderHook(() => useLongPress(onHold));
    act(() =>
      result.current.handlers.onPointerDown(
        standIn<PointerEvent>({ pointerType: "mouse" }),
      ),
    );
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(onHold).not.toHaveBeenCalled();
  });
});
