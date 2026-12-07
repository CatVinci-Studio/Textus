// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { copyOf, GHOST, keepScroll } from "./copy";

describe("a motion copy", () => {
  it("is nobody's: no id or given attribute inside it, hidden and inert", () => {
    const el = document.createElement("div");
    el.id = "row";
    el.innerHTML = `<span id="inner" data-path="/a" role="treeitem">a</span>`;
    const copy = copyOf(el, { strip: ["data-path", "role"] });
    expect(copy.querySelector("[id]")).toBeNull();
    expect(copy.id).toBe("");
    expect(copy.querySelector("[data-path], [role]")).toBeNull();
    expect(copy.getAttribute("aria-hidden")).toBe("true");
    expect(copy.inert).toBe(true);
    expect(copy.classList.contains(GHOST)).toBe(true);
  });

  it("shallow, is the element alone: a layer styled as it is", () => {
    const el = document.createElement("div");
    el.className = "editor";
    el.setAttribute("contenteditable", "true");
    el.innerHTML = "<p>text</p>";
    const copy = copyOf(el, { shallow: true, strip: ["contenteditable"] });
    expect(copy.childNodes).toHaveLength(0);
    expect(copy.className).toBe(`editor ${GHOST}`);
    expect(copy.hasAttribute("contenteditable")).toBe(false);
  });

  it("plain, plays its own animations and is styled as it was, less what is named", () => {
    const el = document.createElement("div");
    el.className = "tab is-drag-lifted";
    el.style.transform = "translate(4px, 0)";
    el.style.color = "red";
    const copy = copyOf(el, {
      classes: ["is-drag-lifted"],
      styles: ["transform"],
      plain: true,
    });
    expect(copy.className).toBe("tab");
    expect(copy.style.transform).toBe("");
    expect(copy.style.color).toBe("red");
    expect(copy.inert).toBeFalsy();
  });

  it("is scrolled as its original's boxes are", () => {
    const el = document.createElement("div");
    el.innerHTML = "<div><p></p></div>";
    const copy = copyOf(el);
    const inner = el.firstElementChild!;
    inner.scrollTop = 120;
    keepScroll(el, copy);
    expect(copy.firstElementChild!.scrollTop).toBe(120);
  });
});
