// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TabPill } from "./TabPill";

afterEach(cleanup);

it("leaves a press on its × to the ×: no tab brought to the front, nothing stopped", () => {
  const onActivate = vi.fn();
  const onClose = vi.fn();
  const { container } = render(
    <TabPill
      tab={{ id: "a", title: "a.md", dirty: false }}
      pane={null}
      place={() => {}}
      isActive={false}
      labels={{ close: "Close", unsaved: "Unsaved" }}
      onActivate={onActivate}
      onClose={onClose}
      onDrag={() => {}}
      onDrop={() => {}}
    />,
  );
  const close = container.querySelector(".tab-pill-close")!;
  const heard = vi.fn();
  document.addEventListener("pointerdown", heard);
  fireEvent.pointerDown(close, { button: 0, pointerType: "touch" });
  fireEvent.pointerUp(close, { button: 0, pointerType: "touch" });
  fireEvent.click(close);
  expect(onClose).toHaveBeenCalledWith("a");
  expect(onActivate).not.toHaveBeenCalled();
  expect(heard).toHaveBeenCalled();
  document.removeEventListener("pointerdown", heard);
  // The tab itself still comes to the front.
  const pill = container.querySelector(".tab-pill")!;
  fireEvent.pointerDown(pill, { button: 0, pointerType: "touch" });
  fireEvent.pointerUp(pill, { button: 0, pointerType: "touch" });
  expect(onActivate).toHaveBeenCalledWith("a");
});
