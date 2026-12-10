import { Suspense, type ReactNode } from "react";
import { CreateStudio } from "../../panels/settings/pages/create-chat-lazy";
import type { SettingsTabProps } from "../../panels/settings/tab/SettingsTab";
import type { Strings } from "../../platform/i18n/strings";
import { lazyComponent } from "../../platform/lazy/lazy-component";
import { lazyModule } from "../../platform/lazy/lazy-module";
import { conversationIn } from "../islands/ai-tabs";
import type { AppPage, PageRequest } from "./page-tabs";

/** What a page is given: where it was asked to go, and what the window
 *  keeps for Settings. */
interface PageProps {
  request: PageRequest | null;
  t: Strings;
  settings: Omit<SettingsTabProps, "page" | "jump">;
}

/**
 * A panel that is a tab among the documents: its id (the page a tab shows,
 * page-tabs.tsx), what it draws, and the command that calls it out
 * (commands.json). The sidebar's panels are registered the same way
 * (frame/sidebar-tabs.tsx); panels.ts lists both.
 */
export interface PagePanel {
  id: AppPage;
  place: "tab";
  /** The command that brings it up, if it has one of its own. */
  command?: string;
  Page: (props: PageProps) => ReactNode;
  /** Its island is a narrow column (the AI's): a page opened from it goes
   *  to an island of documents instead. */
  narrow?: true;
}

// An AI tab: drawn later than the window's first frame, loaded while it
// is idle.
const AiTab = lazyComponent(
  lazyModule("ai-tab", () => import("../islands/AiTab"), { warm: true }),
  (m) => m.AiTab,
);

// Settings' tab loads with Settings, warmed once the window is idle.
const SettingsTab = lazyComponent(
  lazyModule(
    "settings-tab",
    () => import("../../panels/settings/tab/SettingsTab"),
    { warm: true },
  ),
  (m) => m.SettingsTab,
);

// A plugin's tab loads on first open.
const PluginTab = lazyComponent(
  lazyModule(
    "plugin-tab",
    () => import("../../panels/settings/pages/PluginTab"),
  ),
  (m) => m.PluginTab,
);

export const PAGE_PANELS: readonly PagePanel[] = [
  {
    id: "ai",
    place: "tab",
    command: "toggle-agent-panel",
    Page: ({ request }) => <AiTab conversation={conversationIn(request)} />,
    narrow: true,
  },
  {
    // At the page last asked for: each request remounts it there.
    id: "settings",
    place: "tab",
    command: "settings",
    Page: ({ request, settings }) => (
      <Suspense fallback={null}>
        <SettingsTab
          key={request?.at ?? 0}
          {...settings}
          page={request?.to}
          jump={request?.jump as SettingsTabProps["jump"]}
        />
      </Suspense>
    ),
  },
  {
    // Making a theme, a plugin or a skill with the AI: its conversation,
    // filling the tab.
    id: "create",
    place: "tab",
    Page: ({ t }) => (
      <Suspense fallback={null}>
        <div className="create-tab tx-scroll-reveal">
          <CreateStudio t={t} />
        </div>
      </Suspense>
    ),
  },
  {
    // A plugin's page: that of the plugin last asked for.
    id: "plugins",
    place: "tab",
    Page: ({ request, t }) => (
      <Suspense fallback={null}>
        <PluginTab t={t} id={request?.to ?? null} />
      </Suspense>
    ),
  },
];

/** The panel that is the page `id`. */
export function pagePanel(id: AppPage | null): PagePanel | undefined {
  return PAGE_PANELS.find((panel) => panel.id === id);
}
