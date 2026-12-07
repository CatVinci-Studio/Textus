import { expect, it, vi } from "vitest";
import { closeTabScope, forgetWithTab, tabScope } from "./tab-scope";

it("lets go of what is kept for a tab as it closes, and keeps nothing for one already closed", () => {
  const zoom = vi.fn();
  expect(forgetWithTab("a", "zoom", zoom)).toBe(true);
  expect(zoom).not.toHaveBeenCalled();
  closeTabScope("a");
  expect(zoom).toHaveBeenCalledTimes(1);
  // A late caller for the closed tab: let go at once, nothing kept.
  const late = vi.fn();
  expect(forgetWithTab("a", "awaited", late)).toBe(false);
  expect(late).toHaveBeenCalledTimes(1);
  closeTabScope("a");
  expect(late).toHaveBeenCalledTimes(1);
});

it("lets go of what each store kept for the tab as it closes, once each", () => {
  const forget = vi.fn();
  forgetWithTab("t1", "store", forget);
  forgetWithTab("t1", "store", forget);
  expect(tabScope("t1").disposed).toBe(false);
  closeTabScope("t1");
  expect(forget).toHaveBeenCalledOnce();
  closeTabScope("t1");
  expect(forget).toHaveBeenCalledOnce();
});
