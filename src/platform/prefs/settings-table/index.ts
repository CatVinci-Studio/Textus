import type { Settings } from "../settings-types";
import { ADVANCED } from "./advanced";
import { AI } from "./ai";
import { EDIT } from "./edit";
import { FILES } from "./files";
import { LOOK } from "./look";
import { PAGE_GROUPS, type PageGroup } from "./page-groups";
import type { Entry, Row } from "./types";

/**
 * Every setting, once: its key, its default, the values it may hold, and
 * the row that shows it in Settings (the page, the group, the words, the
 * control, whether Common repeats it, where it is left out). The defaults,
 * the check a stored value passes, the pages and the Common page are all
 * read from here; a row too particular for a switch or a list names the
 * component that draws it (panels/settings/rows).
 */
const TABLE = [...LOOK, ...EDIT, ...FILES, ...AI, ...ADVANCED];

// Every key of Settings has its line: a new one that has none fails here.
type Listed = NonNullable<(typeof TABLE)[number]["key"]>;
const everyKeyListed: [Exclude<keyof Settings, Listed>] extends [never]
  ? true
  : Exclude<keyof Settings, Listed> = true;
void everyKeyListed;

export const SETTINGS_TABLE: readonly Entry[] = TABLE;

/** The table's lines that are settings. */
export const SETTING_ENTRIES = SETTINGS_TABLE.filter(
  (entry): entry is Entry & { key: keyof Settings } => entry.key !== undefined,
);

/** What a new install starts from. */
export const DEFAULT_SETTINGS = Object.fromEntries(
  SETTING_ENTRIES.map((entry) => [entry.key, entry.default]),
  // cast: everyKeyListed holds that each key is there, and each helper in
  // types.ts that its default is of the key's type.
) as unknown as Settings;

/** The values each checked setting may hold, by key. */
export const SETTING_CHOICES: Partial<
  Record<keyof Settings, readonly unknown[]>
> = Object.fromEntries(
  SETTING_ENTRIES.filter((entry) => entry.oneOf).map((entry) => [
    entry.key,
    entry.oneOf,
  ]),
);

/** A setting's own row, by key. */
export function rowOf(key: keyof Settings): Row | undefined {
  return SETTING_ENTRIES.find((entry) => entry.key === key)?.row;
}

/** A row to draw: its line of the table, for the key it writes. */
export type RowEntry = Entry & { row: Row };

/** A page's groups with the rows each shows now, in the table's order;
 *  groups with none left out. Common's are the rows marked for it. */
export function pageRows(
  page: string,
  settings: Settings,
): { group: PageGroup; rows: RowEntry[] }[] {
  const groupOf = (row: Row) =>
    page === "common" ? row.common : row.page === page ? row.group : undefined;
  return (PAGE_GROUPS[page] ?? [])
    .map((group) => ({
      group,
      rows: SETTINGS_TABLE.filter(
        (entry): entry is RowEntry =>
          entry.row !== undefined &&
          groupOf(entry.row) === group.id &&
          (entry.row.when?.(settings) ?? true),
      ),
    }))
    .filter(({ rows }) => rows.length > 0);
}

export { PAGE_GROUPS, type PageGroup };
