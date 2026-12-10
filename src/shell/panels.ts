import { sidebarTabs, type SidebarTabDef } from "./frame/sidebar-tabs";
import { PAGE_PANELS, type PagePanel } from "./tabs/page-panels";

/**
 * Every panel of the window, one registration each: Files, Outline, Search,
 * Plugins and Settings' list in the sidebar, with the panels plugins add
 * there; Textus AI, Settings, Create and a plugin's page as tabs among the
 * documents. A registration says what the panel is and how it is called
 * out; where it shows, how it opens and closes and how it moves are the
 * window's, the same for every panel of a place. Nothing in the window is
 * written for one panel by its name (scripts/rules/panel-names.test.ts).
 */
export type Panel = (SidebarTabDef & { place: "sidebar" }) | PagePanel;

/** The panels as the window has them now, plugins' among them. */
export function panels(): Panel[] {
  return [
    ...sidebarTabs().map((tab): Panel => ({ ...tab, place: "sidebar" })),
    ...PAGE_PANELS,
  ];
}
