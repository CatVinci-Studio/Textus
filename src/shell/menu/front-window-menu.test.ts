// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { keyScopeNow } from "./front-window-menu";
import {
  pushKeyScope,
  resetKeyRouterForTests,
} from "../../platform/utils/keys/key-router";

afterEach(() => {
  document.body.innerHTML = "";
  resetKeyRouterForTests();
});

it("tells the menu bar where the keys are: the document, a field, a dialog", () => {
  document.body.innerHTML = `<div class="ProseMirror" contenteditable="true"></div><input class="search">`;
  document.querySelector<HTMLElement>(".ProseMirror")!.focus();
  expect(keyScopeNow()).toBe("document");
  document.querySelector<HTMLElement>(".search")!.focus();
  expect(keyScopeNow()).toBe("field");
  // Any modal layer: a dialog, the picture viewer.
  pushKeyScope({ owns: () => true, modal: true });
  expect(keyScopeNow()).toBe("modal");
});

it("pushes what changed while in front, and the whole snapshot as the window comes to the front", async () => {
  const { sendSnapshot } = await import("./front-window-menu");
  const { menuIpc } = await import("../../platform/ipc");
  const checks = vi.spyOn(menuIpc, "setMenuChecks").mockResolvedValue();
  const scope = vi.spyOn(menuIpc, "setMenuKeyScope").mockResolvedValue();
  const was = { checks: "{}", scope: "document" as const };
  sendSnapshot({ ...was, scope: "field" }, was);
  expect(checks).not.toHaveBeenCalled();
  expect(scope).toHaveBeenCalledWith("field");
  sendSnapshot(was, null);
  expect(checks).toHaveBeenCalledTimes(1);
  expect(scope).toHaveBeenCalledTimes(2);
});
