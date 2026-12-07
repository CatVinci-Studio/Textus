import type { Settings } from "../../platform/prefs/SettingsContext";

/**
 * A case of the typing table, as data: a document, where the caret is, the
 * keys, and the document after. The cases are in cases/, every rule of the
 * table (typing-rules.ts) with at least one it decides;
 * typing-rules.test.ts plays them all, and those with an input method in
 * them once in each engine's order.
 *
 * `keys` are typed a character at a time. In braces:
 * - "{Enter}", "{Backspace}", "{Shift+Enter}", "{Mod+Enter}": those keys;
 *   "{Shift}" is Shift going down, "{wait}" half a second passing.
 * - "{ime:文字}": an input method committing 文字; "{ime:wenzi=>文字}",
 *   typed in as wenzi. "{composing:Enter}": the Enter it takes itself.
 * - "{left}", "{right}": the caret one position back or on, as an arrow
 *   or the engine moves it.
 * - "{replace:“}": the system swapping the typed straight quote for that
 *   curly one.
 */
export interface TypingCase {
  /** The rule's name in the table: one that decides a key of the case. */
  rule: string;
  /** What the case guards, where the rule's own words don't say it. */
  why?: string;
  /** The document before, as Markdown. */
  from: string;
  /** Where the caret is: after this text (the document's end without
   *  it), or before `before`; with `select`, this text selected. */
  after?: string;
  before?: string;
  select?: string;
  /** The engine hands the keys over as typed this many positions from the
   *  caret: WebKit reads a caret at an inline element's edge as inside. */
  misread?: number;
  keys: string;
  /** The document after, as Markdown. */
  to: string;
  /** The caret's line after, "|" at the caret: where it matters. */
  caret?: string;
  /** The text selected after: where it matters. */
  selected?: string;
  settings?: Partial<Settings>;
}
