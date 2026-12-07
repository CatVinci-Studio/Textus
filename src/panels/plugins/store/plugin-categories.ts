import RULES from "./manifest-rules.json";
import type { Strings, TextKey } from "../../../platform/i18n/strings";
import type { PluginManifest } from "./manifest-types";

/** The store's categories, in the order it lists them; a plugin names one
 *  as its manifest's `category`. The schema's enum is this list. */
export type PluginCategory =
  | "notes"
  | "editing"
  | "diagrams"
  | "files"
  | "import"
  | "sync"
  | "ai"
  | "companions";
/** One list with the manifest's reading in Rust, which leaves out a
 *  category this Textus doesn't know (manifest-rules.json). */
export const PLUGIN_CATEGORIES = RULES.categories as readonly PluginCategory[];

/** Where a plugin with no category, or one this Textus doesn't know, goes. */
export type CategoryGroup = PluginCategory | "other";

const LABELS: Record<CategoryGroup, TextKey> = {
  notes: "pluginCategoryNotes",
  editing: "pluginCategoryEditing",
  diagrams: "pluginCategoryDiagrams",
  files: "pluginCategoryFiles",
  import: "pluginCategoryImport",
  sync: "pluginCategorySync",
  ai: "pluginCategoryAi",
  companions: "pluginCategoryCompanions",
  other: "pluginCategoryOther",
};

export function categoryLabel(group: CategoryGroup, t: Strings): string {
  return t[LABELS[group]];
}

/** `items` by category, in the store's order with Other last, each keeping
 *  the order it had; a category with none is left out. */
function groupByCategory<
  T extends { manifest: Pick<PluginManifest, "category"> },
>(items: readonly T[]): { group: CategoryGroup; items: T[] }[] {
  const order: CategoryGroup[] = [...PLUGIN_CATEGORIES, "other"];
  return order
    .map((group) => ({
      group,
      items: items.filter((i) => (i.manifest.category ?? "other") === group),
    }))
    .filter((g) => g.items.length > 0);
}

/** A row of a list by category: the heading before a category's first. */
export interface CategoryRow<T> {
  item: T;
  heading?: string;
}

/** `items` in category order, each category's first headed (none when
 *  they are all in one): the store lists them so, still a plugin a row. */
export function byCategory<
  T extends { manifest: Pick<PluginManifest, "category"> },
>(items: readonly T[], t: Strings): CategoryRow<T>[] {
  const groups = groupByCategory(items);
  return groups.flatMap((g) =>
    g.items.map((item, i) => ({
      item,
      heading:
        groups.length > 1 && i === 0 ? categoryLabel(g.group, t) : undefined,
    })),
  );
}
