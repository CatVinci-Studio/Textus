// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { keyScopeNow } from "./menu-key-scope";

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-modal-open");
});

it("tells the menu bar where the keys are: the document, a field, a dialog", () => {
  document.body.innerHTML = `<div class="ProseMirror" contenteditable="true"></div><input class="search">`;
  document.querySelector<HTMLElement>(".ProseMirror")!.focus();
  expect(keyScopeNow()).toBe("document");
  document.querySelector<HTMLElement>(".search")!.focus();
  expect(keyScopeNow()).toBe("field");
  document.documentElement.setAttribute("data-modal-open", "");
  expect(keyScopeNow()).toBe("modal");
});
