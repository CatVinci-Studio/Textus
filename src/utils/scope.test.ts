// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { liveScopes, Scope } from "./scope";
import { closeTabScope, forgetWithTab, tabScope } from "./tab-scope";

afterEach(() => vi.useRealTimers());

describe("Scope", () => {
  it("takes down what was set up, the last first, once", () => {
    const scope = new Scope("test");
    const order: number[] = [];
    scope.add(() => order.push(1));
    scope.add(() => order.push(2));
    scope.dispose();
    scope.dispose();
    expect(order).toEqual([2, 1]);
  });

  it("removes its listeners and observers, and its timers never fire", () => {
    vi.useFakeTimers();
    const scope = new Scope("test");
    const heard = vi.fn();
    const fired = vi.fn();
    const el = document.createElement("div");
    scope.listen(el, "click", heard);
    const observer = scope.observe({ disconnect: vi.fn() });
    scope.timeout(fired, 10);
    scope.interval(fired, 10);
    scope.dispose();
    el.click();
    vi.advanceTimersByTime(100);
    expect(heard).not.toHaveBeenCalled();
    expect(fired).not.toHaveBeenCalled();
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("disposes its children with it, and takes nothing once disposed", () => {
    const parent = new Scope("parent");
    const child = parent.child("child");
    const gone = vi.fn();
    child.add(gone);
    parent.dispose();
    expect(gone).toHaveBeenCalledOnce();
    expect(child.disposed).toBe(true);
    const late = vi.fn();
    parent.add(late);
    expect(late).toHaveBeenCalledOnce();
    expect(liveScopes().get("parent")).toBeUndefined();
    expect(liveScopes().get("child")).toBeUndefined();
  });

  it("goes on past one that throws", () => {
    const scope = new Scope("test");
    const after = vi.fn();
    scope.add(after);
    scope.add(() => {
      throw new Error("x");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    scope.dispose();
    expect(after).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});

describe("a tab's scope", () => {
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
});

describe("a scope's timers", () => {
  it("let go of a timer once it fired or was cancelled", () => {
    vi.useFakeTimers();
    const scope = new Scope("test");
    for (let i = 0; i < 100; i++) scope.timeout(() => {}, 10);
    const cancel = scope.timeout(() => {}, 1000);
    vi.advanceTimersByTime(20);
    expect(scope.size).toBe(1);
    cancel();
    expect(scope.size).toBe(0);
    scope.dispose();
  });
});
