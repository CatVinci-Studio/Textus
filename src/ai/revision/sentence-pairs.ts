/** Text cut into sentences, each keeping the space and breaks after it, so
 *  they join back into the text exactly. */

/** The one definition of where a sentence ends, which every sentence
 *  pattern here and in unit-reveal.ts is built from. */
const MARKS = {
  /** Stops of the scripts that put no space after them, and an ellipsis:
   *  a sentence over, whatever follows. */
  closed: "。！？؟।…",
  /** Stops that end a sentence only before a space or a break. */
  spaced: "!?;",
  /** The full stop, which also stands in numbers and addresses (3.14). */
  dot: ".",
  /** A full-width semicolon: a sentence end that is not certain alone. */
  wide: "；",
  /** What may close a sentence after its stop. */
  closers: "”’\"')）」』\\]",
};

/** `[…]` of the marks named. */
const any = (...names: (keyof typeof MARKS)[]) =>
  `[${names.map((n) => MARKS[n]).join("")}]`;

/** What follows a stop before the sentence is over: its closers. */
const CLOSE = `${any("closers")}*`;

/** A sentence ended: any script's full stop, a question or exclamation
 *  mark, a semicolon or an ellipsis, then its closing quotes. */
export const SENTENCE_END = new RegExp(
  `${any("closed", "spaced", "dot", "wide")}${CLOSE}\\s*$`,
);

/** Ended for certain, whatever follows (unit-reveal's streaming). */
export const CLOSED_END = new RegExp(`${any("closed")}${CLOSE}$`);

/** Ended by a stop that wants a space after it, the space not yet come. */
export const SPACED_END = new RegExp(`${any("spaced", "dot")}${CLOSE}$`);

/** Ended by a stop and the space after it. */
export const SPACED_ENDED = new RegExp(
  `${any("spaced", "dot", "wide")}${CLOSE}\\s+$`,
);

/** Where no sentence ends: a link's `](destination)` and a web address,
 *  whose `?` and `!` are the address's (`forum?id=3`). An address is ASCII,
 *  so it stops at the CJK text written right after it, and it ends before
 *  the punctuation that closes its sentence. */
const UNSPLIT =
  /\]\([^)\n]*\)|(?:https?:\/\/|www\.)[^\s<>()[\]\u0080-\uffff]*[^\s<>()[\].,;:!?\u0080-\uffff]/
    .source;

const SENTENCE = new RegExp(
  `(?:${UNSPLIT}|[^${MARKS.closed}${MARKS.spaced}${MARKS.dot}${MARKS.wide}\\n]|\\.(?!\\s|$|\\\\\\n|<br\\s*\\/?>)|!(?=\\[))*(?:${any("closed", "spaced", "wide")}+|\\.|\\n+|$)${CLOSE}(?:\\\\\\n|<br\\s*\\/?>|\\s)*`,
  "g",
);

export function splitSentences(text: string): string[] {
  // A full stop ends a sentence only before a space, a line break or the
  // end, not in 3.14 or a URL. A picture's `![` is no exclamation.
  const parts = text.match(SENTENCE) ?? [];
  const out = parts.filter((p) => p.length > 0);
  // Anything the pattern skipped (shouldn't happen) is kept rather than lost.
  return out.join("") === text ? out : [text];
}
