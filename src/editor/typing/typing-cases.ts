import { BLOCK_CASES } from "./cases/blocks";
import { BRACKET_CASES } from "./cases/brackets";
import { RULE_CASES } from "./cases/each-rule";
import { MARK_CASES } from "./cases/marks";
import type { TypingCase } from "./typing-case";

/** Every case of the typing table (typing-case.ts says how one reads). */
export const TYPING_CASES: TypingCase[] = [
  ...RULE_CASES,
  ...MARK_CASES,
  ...BRACKET_CASES,
  ...BLOCK_CASES,
];
