// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sheetRelease, useSheetDrag } from "./sheet-drag";

describe("a sheet let go", () => {
  it("closes when thrown down, quickly when flicked", () => {
    expect(sheetRelease(40, 300, 70, 60)).toBe("close-quick");
    expect(sheetRelease(40, 300, 36, 60)).toBe("close");
  });

  it("closes when left past a third of its height, however slowly", () => {
    expect(sheetRelease(120, 300, 2, 60)).toBe("close");
  });

  it("goes back when let go short, or pushed back up", () => {
    expect(sheetRelease(60, 300, 2, 60)).toBe("back");
    expect(sheetRelease(200, 300, -20, 60)).toBe("back");
  });
});

function touch(el: Element, type: string, y: number, at: number, x = 100) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "timeStamp", { value: at });
  const point = { clientX: x, clientY: y };
  Object.defineProperty(e, "touches", {
    value: type === "touchend" ? [] : [point],
  });
  Object.defineProperty(e, "changedTouches", { value: [point] });
  el.dispatchEvent(e);
  return e;
}

function mount() {
  const onClose = vi.fn();
  const Host = () => {
    const ref = useRef<HTMLDivElement>(null);
    useSheetDrag(ref, onClose);
    return (
      <div className="scrim">
        <div ref={ref} data-testid="sheet">
          <div data-testid="list" />
        </div>
      </div>
    );
  };
  const { getByTestId } = render(<Host />);
  const sheet = getByTestId("sheet");
  Object.defineProperty(sheet, "offsetHeight", { value: 300 });
  return { onClose, sheet, list: getByTestId("list") };
}

describe("a sheet pulled down by a finger", () => {
  afterEach(cleanup);

  it("follows the finger and closes when left far enough down", () => {
    const { onClose, sheet } = mount();
    touch(sheet, "touchstart", 400, 0);
    touch(sheet, "touchmove", 460, 200);
    const moved = touch(sheet, "touchmove", 540, 600);
    expect(sheet.style.translate).toBe("0px 140px");
    // The page behind does not scroll with it.
    expect(moved.defaultPrevented).toBe(true);
    touch(sheet, "touchend", 541, 1000);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sheet.parentElement!.hasAttribute("data-pace")).toBe(false);
  });

  it("marks a flick, so the exit is as quick", () => {
    const { onClose, sheet } = mount();
    touch(sheet, "touchstart", 400, 0);
    touch(sheet, "touchmove", 430, 20);
    touch(sheet, "touchmove", 480, 40);
    touch(sheet, "touchend", 520, 60);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sheet.parentElement!.getAttribute("data-pace")).toBe("quick");
  });

  it("goes back when let go short", () => {
    const { onClose, sheet } = mount();
    touch(sheet, "touchstart", 400, 0);
    touch(sheet, "touchmove", 440, 400);
    touch(sheet, "touchend", 441, 900);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet.style.translate).toBe("");
  });

  it("leaves a list scrolled off its top, and a sideways or upward drag, alone", () => {
    const { onClose, sheet, list } = mount();
    list.scrollTop = 30;
    touch(list, "touchstart", 400, 0);
    touch(list, "touchmove", 600, 50);
    touch(list, "touchend", 600, 60);
    list.scrollTop = 0;
    touch(sheet, "touchstart", 400, 0);
    touch(sheet, "touchmove", 405, 20, 300);
    touch(sheet, "touchmove", 600, 40, 300);
    touch(sheet, "touchend", 600, 60, 300);
    touch(sheet, "touchstart", 400, 0);
    touch(sheet, "touchmove", 300, 50);
    touch(sheet, "touchend", 300, 60);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet.style.translate).toBe("");
  });
});
