// @vitest-environment jsdom
import { afterAll, expect, it, vi } from "vitest";

// Chromium's web view (WebView2, Android), with the Highlight API.
const ua = vi.spyOn(navigator, "userAgent", "get");
ua.mockReturnValue(
  "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/105.0 Safari/537.36 Edg/105.0",
);
class FakeHighlight extends Set<Range> {}
vi.stubGlobal("Highlight", FakeHighlight);
const highlights = new Map<string, FakeHighlight>();
vi.stubGlobal("CSS", { highlights, escape: (v: string) => v });
vi.mock("mermaid", () => ({
  default: { initialize() {}, render: () => new Promise(() => {}) },
}));

const { editorViewCtx } = await import("@milkdown/kit/core");
const { AllSelection } = await import("@milkdown/kit/prose/state");
const { createTestEditor } = await import("../editor-test-kit");

afterAll(() => {
  ua.mockRestore();
  vi.unstubAllGlobals();
});

it("paints Select All itself on every engine, Chromium too", async () => {
  const editor = await createTestEditor("# Title\n\nOne.\n\nTwo.");
  const view = editor.ctx.get(editorViewCtx);
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
  expect(view.dom.classList.contains("is-all-selected")).toBe(true);
  expect(highlights.get("select-all")?.size).toBeGreaterThan(0);
  await editor.destroy();
});
