import { searchFold } from "../../platform/utils/search-fold";

/** One word for each way a modifier is written or typed: ⌘, Cmd, Ctrl and the
 *  stored "mod" are one key to someone looking for a shortcut (the Mac's
 *  ⌘ is the Windows Ctrl), Option and ⌥ are Alt. */
const WORDS: Record<string, string> = {
  "⌘": "mod",
  cmd: "mod",
  command: "mod",
  "⌃": "mod",
  ctrl: "mod",
  control: "mod",
  meta: "mod",
  win: "mod",
  mod: "mod",
  "⌥": "alt",
  opt: "alt",
  option: "alt",
  alt: "alt",
  "⇧": "shift",
  shift: "shift",
};

/** The keys of a combination, however it is written: "mod+shift+k", "⌘⇧K",
 *  "ctrl shift k" all give mod, shift, k. */
export function comboKeys(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[⌘⌃⌥⇧]/g, (symbol) => ` ${symbol} `)
    .replace(/\+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => WORDS[word] ?? word);
}

/** Whether a shortcut answers `query`: its name contains it, or its keys are
 *  the ones the query names - exactly, once it names more than one ("⌘K",
 *  "ctrl k": not ⌘⇧K); one key alone ("k", "⌘") finds every shortcut that
 *  uses it. An empty query asks for all. */
export function shortcutMatches(
  query: string,
  name: string,
  combos: readonly string[],
): boolean {
  const q = query.trim();
  if (!q) return true;
  if (searchFold(name).includes(searchFold(q))) return true;
  const asked = comboKeys(q);
  return combos.some((combo) => {
    const keys = comboKeys(combo);
    if (asked.length === 0) return false;
    if (asked.length === 1) return keys.includes(asked[0]);
    return (
      asked.length === new Set(keys).size &&
      asked.every((key) => keys.includes(key))
    );
  });
}
