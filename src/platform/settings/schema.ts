// Every setting is one row. The settings pages, their search, the defaults
// and the checks on a stored value all come from this table. Keys and
// stored values are 1.4's: an upgrade loses nothing.
//
// A draft, fixed in step 6; step 1 adds the rows it needs.

export type SettingValue = string | number | boolean;

export interface Setting<Value extends SettingValue = SettingValue> {
  key: string;
  default: Value;
  /** For a choice: the values it may take. */
  options?: readonly Value[];
  page:
    | "common"
    | "appearance"
    | "editing"
    | "files"
    | "ai"
    | "plugins"
    | "advanced";
  /** The key of its title in the locale files. */
  title: string;
}

export const settings: Setting[] = [];
