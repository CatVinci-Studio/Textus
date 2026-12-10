import type { TextKey } from "../../i18n/strings";
import type { Settings } from "../settings-types";

/** One choice of a list: its stored value and its name, a string of the
 *  UI's or, where it is the same in every language ("A4"), the text. */
export interface Choice<V> {
  value: V;
  label?: TextKey;
  text?: string;
}

/**
 * Where a setting shows in Settings and what draws it. The control is told
 * from what the row has: `custom` is a component registered by that name
 * (panels/settings/rows), `link` a row that opens another page, `input` a text
 * field, `choices` a list, and none of them a switch.
 */
export interface Row<C = unknown> {
  page: string;
  /** The page's group it is in (page-groups.ts). */
  group: string;
  title?: TextKey;
  /** Behind the row's "?". */
  help?: TextKey;
  /** Under the title. */
  hint?: TextKey;
  choices?: readonly Choice<C>[];
  /** A text field for a machine-read value. */
  input?: { type?: "text" | "url"; placeholder?: string };
  custom?: string;
  link?: string;
  /** Also on the Common page, in this group of it. */
  common?: string;
  /** Left out where it means nothing: another platform, or a setting it
   *  depends on being off. */
  when?: (settings: Settings) => boolean;
  /** For a row that isn't one key's own value (two keys behind one list):
   *  what it shows, and what a pick writes. */
  value?: (settings: Settings) => C;
  change?: (picked: C, settings: Settings) => Partial<Settings>;
}

/** One line of the table: a setting (its key, its default, the values it
 *  may hold, its row if it has one), or a row that belongs to no key. */
export interface Entry<K extends keyof Settings = keyof Settings> {
  key?: K;
  default?: Settings[K];
  /** The values a stored one is checked against; anything else reads as
   *  the default. */
  oneOf?: readonly unknown[];
  row?: Row;
}

type RowAt = Omit<Row<never>, "choices" | "value" | "change" | "input">;

/** A setting with no row of its own: state, or a part of another's row. */
export function stored<K extends keyof Settings>(
  key: K,
  fallback: Settings[K],
  oneOf?: readonly Settings[K][],
): Entry<K> {
  return { key, default: fallback, oneOf };
}

/** A switch. */
export function toggle<K extends keyof Settings>(
  key: K,
  fallback: Settings[K] & boolean,
  row: RowAt,
): Entry<K> {
  return { key, default: fallback, row };
}

/** A list of the setting's own values. */
export function choice<K extends keyof Settings>(
  key: K,
  fallback: Settings[K],
  choices: readonly Choice<Settings[K]>[],
  row: RowAt,
): Entry<K> {
  return {
    key,
    default: fallback,
    oneOf: choices.map((c) => c.value),
    row: { ...row, choices },
  };
}

/** A setting whose row shows something worked out from it (and perhaps
 *  from another): a list or, with no choices, a switch. */
export function derived<K extends keyof Settings, C>(
  key: K,
  fallback: Settings[K],
  row: Row<C> & Required<Pick<Row<C>, "value" | "change">>,
): Entry<K> {
  return { key, default: fallback, row: row as Row };
}

/** A text field. */
export function text<K extends keyof Settings>(
  key: K,
  fallback: Settings[K] & string,
  row: RowAt & Required<Pick<Row, "input">>,
): Entry<K> {
  return { key, default: fallback, row };
}

/** A setting drawn by a registered component. With `choices` (its values,
 *  named) another place can offer the same setting as a list. */
export function custom<K extends keyof Settings>(
  key: K,
  fallback: Settings[K],
  id: string,
  row: Omit<RowAt, "custom"> & { choices?: readonly Choice<Settings[K]>[] },
  oneOf?: readonly Settings[K][],
): Entry<K> {
  return {
    key,
    default: fallback,
    oneOf: oneOf ?? row.choices?.map((c) => c.value),
    row: { ...row, custom: id },
  };
}

/** A row that is no setting's: a link, a button, a status. */
export function row<C = unknown>(at: Row<C>): Entry<never> {
  return { row: at as Row };
}

/** The choices named `<prefix><Value>` in the strings ("pdfMargin" and
 *  "narrow": pdfMarginNarrow). */
export function named<const V extends string>(
  prefix: string,
  values: readonly V[],
): Choice<V>[] {
  return values.map((value) => ({
    value,
    label: `${prefix}${value[0].toUpperCase()}${value.slice(1)}` as TextKey,
  }));
}
