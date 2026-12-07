import { useCallback, useEffect } from "react";
import { makeBlankTab, type HelpDoc } from "../editor/document/doc-tabs";
import { helpDocContent } from "./help/help-docs";
import type { Lang } from "../platform/i18n/langs";
import type { TabState } from "./tabs/useTabState";

const HELP_DOCS: readonly HelpDoc[] = ["markdown", "agent"];

/**
 * Help guides open as clean pathless drafts in the UI language: free to
 * play with, closed without saving.
 */
export function useHelpTabs(opts: {
  tabState: TabState;
  language: Lang;
  stopTutorial: () => void;
}) {
  const { tabState, language, stopTutorial } = opts;
  const { setTabs, setActiveTabId, liveTabs } = tabState;

  // Switching the UI language swaps the text of every unedited open guide.
  const guideOpen = tabState.tabs.some((tab) => tab.helpDoc);
  useEffect(() => {
    if (!guideOpen) return;
    let current = true;
    void Promise.all(
      HELP_DOCS.map((doc) => helpDocContent(doc, language)),
    ).then((texts) => {
      if (!current) return;
      const guide = new Map(HELP_DOCS.map((doc, i) => [doc, texts[i]]));
      setTabs((prev) => {
        let changed = false;
        const next = prev.map((tab) => {
          const content = tab.helpDoc && guide.get(tab.helpDoc);
          if (!content || tab.content !== tab.savedContent) return tab;
          if (content === tab.content) return tab;
          changed = true;
          return {
            ...tab,
            content,
            savedContent: content,
            reloadKey: tab.reloadKey + 1,
          };
        });
        return changed ? next : prev;
      });
    });
    return () => {
      current = false;
    };
  }, [language, guideOpen, setTabs]);
  const openHelpTab = useCallback(
    (doc: HelpDoc) => {
      // A guide is never part of an onboarding run: a persisted tutorial
      // would otherwise float over it.
      stopTutorial();
      // Asked again before the text came (a second click), the guide added
      // first is the one shown: the tab list decides, as it is updated.
      void helpDocContent(doc, language).then((content) => {
        const fresh = {
          ...makeBlankTab(),
          content,
          savedContent: content,
          helpDoc: doc,
        };
        // Decided once, from the live tab list (not the last render's):
        // the one already open, else the fresh one, added.
        const existing = liveTabs().find((tab) => tab.helpDoc === doc);
        if (!existing) setTabs((prev) => [...prev, fresh]);
        setActiveTabId(existing?.id ?? fresh.id);
      });
    },
    [language, stopTutorial, setTabs, setActiveTabId, liveTabs],
  );

  return { openHelpTab };
}
