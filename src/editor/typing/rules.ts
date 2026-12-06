// What a key does beyond putting its character in: pairs, list
// continuation, quotes, what an input method leaves behind. One row each:
// in this place, this key, gives that. The tests are the same shape as
// data: Markdown in, keys, Markdown out.
//
// A draft, fixed in step 2 when the first rule moves in.

export interface TypingRule {
  name: string;
  /** The key, or the text an input method committed. */
  key: string;
  /** The text of the block before and after the caret must match. */
  before?: RegExp;
  after?: RegExp;
  /** What replaces the matched text; "|" is where the caret ends up. */
  gives: string;
}

export const typingRules: TypingRule[] = [];
