// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useDocumentsApart } from "./useDocumentsApart";
import { isPanelPane } from "./panel-pane";
import {
  resetWindowModelForTests,
  setWindowTabs,
  startWindowTabs,
  windowLayout,
  windowTabs,
} from "../../ui/layout/store";
import { panesOf, type Pane } from "../../ui/layout/tree";
import type { DocTab } from "../../editor/document/doc-tabs";
import { standIn } from "../../platform/utils/stand-in";

afterEach(() => {
  cleanup();
  resetWindowModelForTests();
});

const ai = standIn<DocTab>({
  id: "ai",
  view: { kind: "page", view: "ai" },
});
const doc = { id: "doc" } as DocTab;

it("puts a document opened in the AI's island (Ctrl/⌘ N, the sidebar) beside it", () => {
  startWindowTabs([ai], () => ({ id: "blank" }) as DocTab);
  const isPanel = (p: Pane) =>
    isPanelPane(p, (id) => windowTabs<DocTab>().find((t) => t.id === id)?.view);
  const { rerender } = renderHook(
    ({ tabs }) => useDocumentsApart(tabs, isPanel),
    { initialProps: { tabs: [ai] } },
  );
  act(() => setWindowTabs<DocTab>((prev) => [...prev, doc]));
  rerender({ tabs: [ai, doc] });
  expect(panesOf(windowLayout().root).map((p) => p.tabs)).toEqual([
    ["doc"],
    ["ai"],
  ]);
});
