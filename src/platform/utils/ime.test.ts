// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { afterComposition, isImeKey } from "./ime";

describe("isImeKey", () => {
  it("knows a composing key by its flag or by WebKit's keyCode 229", () => {
    expect(isImeKey(new KeyboardEvent("keydown", { isComposing: true }))).toBe(
      true,
    );
    expect(isImeKey(new KeyboardEvent("keydown", { keyCode: 229 }))).toBe(true);
    expect(isImeKey(new KeyboardEvent("keydown", { key: "a" }))).toBe(false);
  });

  it("knows Chromium's Process key and an editor's own composition", () => {
    expect(isImeKey(new KeyboardEvent("keydown", { key: "Process" }))).toBe(
      true,
    );
    const key = new KeyboardEvent("keydown", { key: "a" });
    expect(isImeKey(key, { composing: true })).toBe(true);
    expect(isImeKey(key, { composing: false })).toBe(false);
  });

  it("reads a React event's native one", () => {
    const nativeEvent = new KeyboardEvent("keydown", { keyCode: 229 });
    expect(isImeKey({ nativeEvent })).toBe(true);
  });
});

const fire = (event: Event) => window.dispatchEvent(event);
const start = () => fire(new CompositionEvent("compositionstart"));
const end = (data = "好") =>
  fire(new CompositionEvent("compositionend", { data }));
const input = (inputType: string) =>
  fire(new InputEvent("input", { inputType }));
const microtasks = () => Promise.resolve();

describe("afterComposition", () => {
  it("runs at once with no composition open", () => {
    let ran = 0;
    afterComposition(() => ran++);
    expect(ran).toBe(1);
  });

  it("waits for a composition, but not for one whose end was lost with the focus", () => {
    let ran = 0;
    start();
    afterComposition(() => ran++);
    expect(ran).toBe(0);
    fire(new FocusEvent("blur"));
    afterComposition(() => ran++);
    expect(ran).toBe(1);
  });

  it("settles in Blink the microtask after compositionend, the commit read in", async () => {
    const ran: string[] = [];
    start();
    input("insertCompositionText");
    afterComposition(() => ran.push("first"));
    end();
    expect(ran).toEqual([]);
    await microtasks();
    expect(ran).toEqual(["first"]);
  });

  it("settles in macOS WebKit the microtask after compositionend, the commit inserted before it", async () => {
    const ran: string[] = [];
    start();
    input("insertCompositionText");
    input("deleteCompositionText");
    input("insertFromComposition");
    afterComposition(() => ran.push("pair"));
    end();
    expect(ran).toEqual([]);
    await microtasks();
    expect(ran).toEqual(["pair"]);
  });

  it("settles in WebKit only once the commit is inserted after compositionend", async () => {
    const ran: string[] = [];
    start();
    input("insertCompositionText");
    input("deleteCompositionText");
    end();
    afterComposition(() => ran.push("pair"));
    await microtasks();
    expect(ran).toEqual([]);
    input("insertFromComposition");
    await microtasks();
    expect(ran).toEqual(["pair"]);
  });

  it("settles an empty WebKit commit, and one whose insertion never came at the next key", async () => {
    const ran: string[] = [];
    start();
    input("deleteCompositionText");
    afterComposition(() => ran.push("cancelled"));
    end("");
    await microtasks();
    expect(ran).toEqual(["cancelled"]);
    start();
    input("deleteCompositionText");
    afterComposition(() => ran.push("next key"));
    end();
    await microtasks();
    expect(ran).toEqual(["cancelled"]);
    // The input method's confirming key comes before its insertion.
    fire(new KeyboardEvent("keydown", { keyCode: 229 }));
    expect(ran).toEqual(["cancelled"]);
    fire(new KeyboardEvent("keydown", { key: "a" }));
    expect(ran).toEqual(["cancelled", "next key"]);
  });

  it("runs repairs before what reacts to the text, whatever asked first", async () => {
    const ran: string[] = [];
    start();
    afterComposition(() => ran.push("react"));
    afterComposition(() => ran.push("repair"), "repair");
    end();
    await microtasks();
    expect(ran).toEqual(["repair", "react"]);
  });

  it("runs what waited once its composition ends, and never at a later one's", async () => {
    const ran: string[] = [];
    start();
    afterComposition(() => ran.push("first"));
    end();
    await microtasks();
    expect(ran).toEqual(["first"]);
    // One whose composition was lost with the focus is dropped: the next
    // composition, in another place, must not carry it out.
    start();
    afterComposition(() => ran.push("lost"));
    fire(new FocusEvent("blur"));
    start();
    end();
    await microtasks();
    expect(ran).toEqual(["first"]);
  });
});
