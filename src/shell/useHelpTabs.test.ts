// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { DocTab } from "../editor/document/doc-tabs";
import type { TabState } from "./tabs/useTabState";
import { useHelpTabs } from "./useHelpTabs";
import { standIn } from "../platform/utils/stand-in";

vi.mock("../editor/document/doc-tabs", async (actual) => ({
  ...(await actual<typeof import("../editor/document/doc-tabs")>()),
  helpDocContent: async (doc: string) => `# ${doc}`,
}));

it("one guide is added though asked for twice before its text came", async () => {
  let tabs: DocTab[] = [];
  let active = "";
  const tabState = standIn<TabState>({
    tabs,
    liveTabs: () => tabs,
    setTabs: (next: DocTab[] | ((prev: DocTab[]) => DocTab[])) => {
      tabs = typeof next === "function" ? next(tabs) : next;
    },
    setActiveTabId: (next: string | ((prev: string) => string)) => {
      active = typeof next === "function" ? next(active) : next;
    },
  });
  const { result } = renderHook(() =>
    useHelpTabs({ tabState, language: "en", stopTutorial: () => {} }),
  );
  result.current.openHelpTab("markdown");
  result.current.openHelpTab("markdown");
  await vi.waitFor(() => expect(active).not.toBe(""));
  await Promise.resolve();
  expect(tabs.filter((tab) => tab.helpDoc === "markdown")).toHaveLength(1);
  expect(active).toBe(tabs[0].id);
});
