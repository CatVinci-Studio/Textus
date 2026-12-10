// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { standIn } from "../platform/utils/stand-in";

vi.mock("../platform/capabilities", async (real) => ({
  ...(await real<typeof import("../platform/capabilities")>()),
  isMobileApp: true,
  isIOSApp: true,
}));

const { closeViews, openView } = await import("./editor-view-kit");

afterEach(closeViews);

const box = () => DOMRect.fromRect({ x: 0, y: 0, width: 1, height: 16 });
Range.prototype.getClientRects = () => standIn<DOMRectList>([box()]);
Range.prototype.getBoundingClientRect = box;

describe("the drawn caret on an iPhone or iPad", () => {
  it("stands in for WKWebView's caret there too", async () => {
    const t = await openView("one two");
    vi.spyOn(t.view, "hasFocus").mockReturnValue(true);
    t.view.dom.dispatchEvent(new Event("focus"));
    await new Promise((resolve) => setTimeout(resolve, 40));
    const root = t.view.dom.parentElement!;
    expect(root.classList.contains("drawn-caret-on")).toBe(true);
    expect(root.querySelector<HTMLElement>(".drawn-caret")?.hidden).toBe(false);
  });
});
