// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { EditorView } from "@milkdown/kit/prose/view";
import { useMarginRoom } from "./margin-layout";
import { setTabZoom } from "../../engine/zoom/tab-zoom";
import { closeTabScope } from "../../utils/tab-scope";
import { standIn } from "../../utils/stand-in";

afterEach(() => {
  closeTabScope("t");
  document.body.innerHTML = "";
});

it("measures the margin's room again when its own tab's zoom changes", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // A tab's view in the main pane, as the islands draw it.
  document.body.innerHTML =
    '<div class="main-pane"><div data-tab-id="t"><div class="scroll"><div class="content"><div class="pm"></div></div></div></div></div>';
  const scrollEl = document.querySelector<HTMLElement>(".scroll")!;
  const contentEl = document.querySelector<HTMLElement>(".content")!;
  Object.defineProperty(scrollEl, "clientWidth", { value: 1200 });
  const measured = vi.spyOn(contentEl, "getBoundingClientRect");
  const view = standIn<EditorView>({ dom: document.querySelector(".pm") });
  renderHook(() => useMarginRoom(view, scrollEl, contentEl, () => {}, false));
  const before = measured.mock.calls.length;
  // Zoom not together: only this tab's zoom moves, not the window's.
  setTabZoom("t", 1.5);
  expect(measured.mock.calls.length).toBeGreaterThan(before);
  vi.unstubAllGlobals();
});
