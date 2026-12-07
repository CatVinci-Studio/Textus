import { BLOCK_RULES } from "./block-rules";
import { BRACKET_RULES } from "./bracket-rules";
import { MARK_RULES } from "./mark-rules";
import { MATH_RULES } from "./math-rules";
import type { TypingGroup, TypingRule } from "./rule";
import { TASK_RULES } from "./task-rules";

/**
 * The typing table: what a key typed into the text makes of it, beyond the
 * character itself. One rule a line - in what situation, on what key, the
 * text becomes what - asked in this order, group by group; the first rule
 * to take the key ends it. One runner asks them all (typing-plugin.ts), and
 * every rule has its cases as data, Markdown in and Markdown out
 * (typing-cases.ts).
 *
 * The order is the rules' precedence: a mark's delimiter before a bracket,
 * a bracket before a formula's dollar, then the task box; the block the
 * caret is in last.
 */
export const TYPING_GROUPS: readonly TypingGroup[] = [
  MARK_RULES,
  BRACKET_RULES,
  MATH_RULES,
  TASK_RULES,
  BLOCK_RULES,
];

/** Every rule of the table, in order. */
export const TYPING_RULES: readonly TypingRule[] = TYPING_GROUPS.flatMap(
  (group) => group.rules,
);
