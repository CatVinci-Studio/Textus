// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePushedSidebar } from "./usePushedSidebar";

function touch(type: string, x: number, at: number, list = "touches") {
  const e = new Event(type, { bubbles: true });
  Object.defineProperty(e, "timeStamp", { value: at });
  const point = { clientX: x, clientY: 100 };
  Object.defineProperty(e, "touches", {
    value: list === "touches" ? [point] : [],
  });
  Object.defineProperty(e, "changedTouches", { value: [point] });
  document.body.dispatchEvent(e);
}

function swipeIn(ms: number) {
  touch("touchstart", 4, 1000);
  touch("touchend", 160, 1000 + ms, "changed");
}

const pace = () => document.documentElement.dataset.pushPace;

describe("a phone's sidebar swiped in", () => {
  afterEach(() => delete document.documentElement.dataset.pushPace);

  function mount() {
    const setOpen = vi.fn();
    const Host = () => {
      usePushedSidebar(true, false, setOpen, "a");
      return null;
    };
    render(<Host />);
    setOpen.mockClear();
    return setOpen;
  }

  it("lands at the pace the finger let go", () => {
    const setOpen = mount();
    swipeIn(100);
    expect(setOpen).toHaveBeenCalledWith(true);
    expect(pace()).toBe("quick");
    swipeIn(250);
    expect(pace()).toBe("brisk");
    swipeIn(900);
    expect(pace()).toBeUndefined();
  });

  it("keeps the pace for that push only", () => {
    mount();
    swipeIn(100);
    const page = document.createElement("div");
    page.className = "main-pane";
    document.body.append(page);
    const landed = new Event("transitionend", { bubbles: true });
    Object.defineProperty(landed, "propertyName", { value: "transform" });
    page.dispatchEvent(landed);
    expect(pace()).toBeUndefined();
  });
});
