// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import { registerSourceView, whenSourceBuilt } from "./source-view-registry";
import { standIn } from "../../utils/stand-in";

function sourceIn(tab: HTMLElement) {
  const host = document.createElement("div");
  host.className = "source-view";
  tab.append(host);
  registerSourceView(host, standIn<EditorView>({}), () => {});
  return host;
}

it("answers as the tab's source editor is built, not before, and never for another tab's", () => {
  const tab = document.createElement("div");
  const other = document.createElement("div");
  const ready = vi.fn();
  whenSourceBuilt(() => tab, ready);
  sourceIn(other);
  expect(ready).not.toHaveBeenCalled();
  const host = sourceIn(tab);
  expect(ready).toHaveBeenCalledTimes(1);
  expect(ready.mock.calls[0][0].host).toBe(host);
  // Built already: at once.
  const now = vi.fn();
  whenSourceBuilt(() => tab, now);
  expect(now).toHaveBeenCalledTimes(1);
});

it("drops a wait that was cancelled", () => {
  const tab = document.createElement("div");
  const ready = vi.fn();
  whenSourceBuilt(() => tab, ready)();
  sourceIn(tab);
  expect(ready).not.toHaveBeenCalled();
});
