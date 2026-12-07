// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import { registerSourceView, eachSourceBuilt } from "./source-view-registry";
import { standIn } from "../../platform/utils/stand-in";

function sourceIn(tab: HTMLElement) {
  const host = document.createElement("div");
  host.className = "source-view";
  tab.append(host);
  registerSourceView(host, standIn<EditorView>({}), () => {});
  return host;
}

it("answers as the tab's source editor is built and each time it is built again, not before, and never for another tab's", () => {
  const tab = document.createElement("div");
  const other = document.createElement("div");
  const ready = vi.fn();
  eachSourceBuilt(() => tab, ready);
  sourceIn(other);
  expect(ready).not.toHaveBeenCalled();
  const host = sourceIn(tab);
  expect(ready).toHaveBeenCalledTimes(1);
  expect(ready.mock.calls[0][0].host).toBe(host);
  // Built again (torn down and rebuilt on mount): told again.
  const again = sourceIn(tab);
  expect(ready).toHaveBeenCalledTimes(2);
  expect(ready.mock.calls[1][0].host).toBe(again);
  // Built already: at once.
  const now = vi.fn();
  eachSourceBuilt(() => tab, now);
  expect(now).toHaveBeenCalledTimes(1);
});

it("drops a wait that was cancelled", () => {
  const tab = document.createElement("div");
  const ready = vi.fn();
  eachSourceBuilt(() => tab, ready)();
  sourceIn(tab);
  expect(ready).not.toHaveBeenCalled();
});
