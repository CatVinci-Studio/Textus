// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../platform/i18n/locales/en";

const listened = vi.fn();
vi.mock("./finder-drag", () => ({
  watchSystemDrags: () => {
    listened();
    return () => {};
  },
}));
const { useFileDrops } = await import("./useFileDrops");

afterEach(cleanup);

it("listens to the system's drags once, though the window's callbacks change with each tab brought to the front", () => {
  const input = () => ({
    openFile: vi.fn(async () => {}),
    openPathInTab: vi.fn(async () => {}),
    openFolder: vi.fn(),
    folder: null,
    t: en,
  });
  const { rerender } = renderHook((props) => useFileDrops(props), {
    initialProps: input(),
  });
  // A click in the other island, and back: new callbacks each time.
  for (let i = 0; i < 4; i++) rerender(input());
  expect(listened).toHaveBeenCalledTimes(1);
});
