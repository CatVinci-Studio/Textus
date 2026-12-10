import { fill } from "../platform/i18n/fill";
import { Suspense, useEffect, useState } from "react";
import { onCreateAsked } from "../panels/ai/chat/create-request";
import { lazyModule } from "../platform/lazy/lazy-module";
import { lazyComponent } from "../platform/lazy/lazy-component";
import {
  openExtensionsTab,
  openPluginPage,
} from "../panels/settings/pages/extensions-tab";
import type { SettingsPanelProps } from "../panels/settings/SettingsPanel";
import { Presence } from "../ui/motion/usePresence";
import { isPhoneLayout } from "../platform/phone-layout";
import { SHOW_SIDEBAR_TAB_EVENT, sendAppEvent } from "../platform/utils/events";
import {
  OPEN_SETTINGS_PAGE_EVENT,
  resolveSettingsPage,
  showSettingsList,
  type SettingsPageRequest,
} from "../ui/registry/settings-nav";
import {
  pluginName,
  pluginRecord,
} from "../panels/plugins/store/plugin-records";
import { pageOf, pageTab, showPage, type PageRequest } from "./tabs/page-tabs";
import { pagePanel } from "./tabs/page-panels";
import { placeOnArrival, tabInUse } from "../ui/layout/store";
import { moveTab } from "../ui/layout/ops";
import { panesOf } from "../ui/layout/tree";
import { namePageTabs } from "../editor/document/doc-tabs";
import { settingsPage } from "../panels/settings/settings-pages";

// A Settings tab is named by the page it shows: "Settings: General".
namePageTabs("settings", (state, t) => {
  const to = (state as PageRequest | undefined)?.to;
  const page = to && settingsPage(to === "updates" ? "about" : to);
  return page ? fill(t.settingsPageTab, { page: page.label(t) }) : null;
});
import type { TabState } from "./tabs/useTabState";

/** Settings asked for from the AI's column: its new tab goes to an island
 *  of documents, not the AI's narrow one. */
function showSettings(tabs: TabState, to?: string, jump?: unknown): void {
  // A narrow column's page (the AI's).
  const isAi = (id: string) =>
    !!pagePanel(pageOf(tabs.tabsRef.current.find((tab) => tab.id === id)))
      ?.narrow;
  const fromAi = isAi(tabInUse());
  const made = showPage(tabs, "settings", to, undefined, jump);
  if (made && fromAi)
    placeOnArrival(made, (now) => {
      const home = now && panesOf(now.root).find((p) => !p.tabs.some(isAi));
      return (home && moveTab(now, made, home.id)) || now;
    });
}

/** Settings and Plugins as tabs: everywhere but a phone's layout, where
 *  they come up as a sheet over the window. Read as each opens. */
const inTabs = () => !isPhoneLayout();

/** A plugin's name, for its tab. */
const pluginTitle = (id: string) => {
  const record = pluginRecord(id);
  return record ? pluginName(record) : id;
};

// Settings loads on first open, warmed once the window is idle.
const SettingsPanel = lazyComponent(
  lazyModule("settings", () => import("../panels/settings/SettingsPanel"), {
    warm: true,
  }),
  (m) => m.SettingsPanel,
);

/** The page Settings opens at: General, or Plugins from that menu. */
/** Where Settings opens: a page, or "updates" - About, checking. */
type SettingsStart = "common" | "extensions" | "updates" | (string & {});

/** Whether Settings is open, and at which page. Each request counts, so
 *  one made while Settings is open goes to its page from wherever it was.
 *  Settings and Plugins are tabs (page-tabs.tsx): a request brings the tab
 *  to the front, at its page; in a phone's layout Settings is a sheet over
 *  the window. */
export function useSettingsOpening(tabs: TabState) {
  const [state, setState] = useState<{
    open: SettingsStart | null;
    request: number;
  }>({ open: null, request: 0 });
  const request = (open: SettingsStart | null) =>
    setState((s) => ({ open, request: s.request + 1 }));
  // A request for Create no open tab took: Extensions, on Create, which
  // takes it as it mounts.
  useEffect(() => {
    const open = () => {
      openExtensionsTab("create");
      // Making a theme, a plugin or a skill with the AI: a tab of its own.
      if (inTabs()) showPage(tabs, "create");
      else setState((s) => ({ open: "extensions", request: s.request + 1 }));
    };
    const stopCreate = onCreateAsked(open);
    // A page picked in the sidebar's list, or a search result there.
    const page = (e: Event) => {
      const { page: asked, jump } = (e as CustomEvent<SettingsPageRequest>)
        .detail;
      const page = resolveSettingsPage(asked);
      // A phone's Settings is the sheet, from anywhere.
      if (!inTabs()) setState((s) => ({ open: page, request: s.request + 1 }));
      else showSettings(tabs, page, jump);
    };
    window.addEventListener(OPEN_SETTINGS_PAGE_EVENT, page);
    return () => {
      stopCreate();
      window.removeEventListener(OPEN_SETTINGS_PAGE_EVENT, page);
    };
  }, [tabs]);
  return {
    open: state.open,
    request: state.request,
    openSettings: () => {
      if (!inTabs()) return request("common");
      showSettingsList();
      // Not open: at General. Open: brought forward where it was.
      const open = !!pageTab(tabs, "settings");
      showSettings(tabs, open ? undefined : "common");
    },
    openUpdates: () => {
      if (!inTabs()) return request("updates");
      showSettingsList();
      showSettings(tabs, "updates");
    },
    openPluginSettings: (id?: string) => {
      // A plugin's page in its tab; the list itself is the sidebar's.
      if (inTabs())
        return id
          ? showPage(tabs, "plugins", id, pluginTitle(id))
          : sendAppEvent(SHOW_SIDEBAR_TAB_EVENT, "plugins");
      if (id) openPluginPage(id);
      else openExtensionsTab("plugins");
      request("extensions");
    },
    close: () => request(null),
  };
}

/** Settings over the window, loaded the first time it opens. */
export function SettingsLayer({
  opening,
  ...props
}: Omit<SettingsPanelProps, "onClose" | "initialCategory"> & {
  opening: ReturnType<typeof useSettingsOpening>;
}) {
  const { open, request, close } = opening;
  return (
    // The longest exit is the phone's: the page going back down.
    <Presence show={open !== null}>
      {open && (
        <Suspense fallback={null}>
          <SettingsPanel
            key={request}
            {...props}
            onClose={close}
            initialCategory={open}
          />
        </Suspense>
      )}
    </Presence>
  );
}
