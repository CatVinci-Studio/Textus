import type { ComponentType } from "react";
import { TablePage } from "./pages/TablePage";
import { AiOffFence } from "./pages/AiOffFence";
import { PAGE_GROUPS } from "../../platform/prefs/settings-table";
import { settingsPages, type SettingsPageDef } from "./settings-pages";
import { SettingsIndexing } from "./indexing";
import type { SearchablePage } from "./SettingsSearch";
import type { SettingsPageProps } from "./pages/types";

/** The built-in Settings pages' components, by page id: each drawn from
 *  the settings table. Loaded with Settings (its tab, its sheet, its list's
 *  search), never at startup. */
const BUILT_IN: Record<
  string,
  ComponentType<SettingsPageProps>
> = Object.fromEntries(
  Object.keys(PAGE_GROUPS).map((page) => [
    page,
    (props: SettingsPageProps) => <TablePage {...props} page={page} />,
  ]),
);

/** Each Textus AI page, drawn dimmed and inert while Textus AI is off: its
 *  rows stay readable and searchable. */
const NEEDS_AI = new Map<
  ComponentType<SettingsPageProps>,
  ComponentType<SettingsPageProps>
>();

function needsAi(
  Page: ComponentType<SettingsPageProps>,
): ComponentType<SettingsPageProps> {
  let Guarded = NEEDS_AI.get(Page);
  if (!Guarded) {
    Guarded = function NeedsAi(props: SettingsPageProps) {
      return (
        <AiOffFence off={!props.settings.textusAi} t={props.t}>
          <Page
            {...props}
            indexing={props.indexing || !props.settings.textusAi}
          />
        </AiOffFence>
      );
    };
    NEEDS_AI.set(Page, Guarded);
  }
  return Guarded;
}

/** What draws `page`: a plugin's own component, or the built-in one. */
export function pageComponent(
  page: SettingsPageDef,
): ComponentType<SettingsPageProps> {
  const Page = page.Page ?? BUILT_IN[page.id] ?? (() => null);
  // Models fences itself: its own switch must stay in reach while off.
  return page.group === "ai" && page.id !== "models" ? needsAi(Page) : Page;
}

/** Every page drawn for the search's index, out of sight and never used,
 *  with the caller's props: the sheet's say `phone`, which decides the
 *  rows a page has. `name` heads a page's results where they are grouped. */
export function searchablePages(
  name: (page: SettingsPageDef) => string,
  props: (page: SettingsPageDef) => SettingsPageProps,
): SearchablePage[] {
  // Common repeats rows of the other pages: a row is found where it lives.
  const pages = settingsPages().filter((page) => page.id !== "common");
  return pages.map((page) => {
    const Page = pageComponent(page);
    return {
      key: page.id,
      name: name(page),
      render: () => (
        <SettingsIndexing.Provider value>
          <Page {...props(page)} indexing />
        </SettingsIndexing.Provider>
      ),
    };
  });
}
