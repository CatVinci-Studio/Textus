import { useEffect } from "react";
import { useIOSDocumentsFolder } from "../platform/native-files";
import { rememberIOSDocument } from "../editor/document/ios-recents";
import { PAUSE_FEATURES_THRESHOLD } from "../editor/large-doc";
import { tabIsDirty, tabTitle, type DocTab } from "../editor/document/doc-tabs";
import type { Strings } from "../platform/i18n/strings";
import { useDocumentInFront } from "./tabs/useDocumentInFront";

/**
 * What the window shows about the document in front: the active tab, the
 * tree's folder with no document saved, and the window bar's readouts.
 */
export function useActiveDocument(
  tabs: DocTab[],
  activeTabId: string,
  t: Strings,
) {
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  // With no file open the tree is empty, except on iOS, where the app's
  // Documents folder is home.
  const documentsFolder = useIOSDocumentsFolder();
  useEffect(() => {
    void rememberIOSDocument(activeTab.path);
  }, [activeTab.path]);
  // A markdown-length proxy for the size the plugins check: close enough
  // for a status indicator.
  const featuresPaused = activeTab.content.length > PAUSE_FEATURES_THRESHOLD;
  const activeDirty = tabIsDirty(activeTab);
  const activeTitle = tabTitle(activeTab, t);
  // What the sidebar lists (Outline, Search): the document in front, not
  // the tab in use - a click in the AI's conversation leaves the outline on
  // the document beside it.
  const frontId = useDocumentInFront();
  const frontDoc = tabs.find((tab) => tab.id === frontId) ?? activeTab;

  return {
    activeTab,
    documentsFolder,
    featuresPaused,
    activeDirty,
    activeTitle,
    frontDoc,
  };
}
