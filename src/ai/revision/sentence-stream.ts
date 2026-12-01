/** A rewrite by sentences laid out as it streams. The backend names each
 *  changed sentence before its text (agent/drafts.rs): an op replaces the
 *  original units [from, to) - an insertion where they are equal - so every
 *  sentence is in its final place as soon as it begins, and nothing is
 *  guessed. Whole new text (the fallback) streams in whole and is laid out
 *  once finished (`diffSentences`). */

/** One piece of the layout, over original units [start, end). */
type StreamPiece = {
  kind: "change";
  start: number;
  end: number;
  before: string;
  after: string;
};

/** The sentence being written. */
interface StreamPartial {
  text: string;
  /** The original unit it replaces - struck while it is written - or null
   *  for new text written before original `at`. */
  rewrites: number | null;
  at: number;
}

export interface StreamLayout {
  /** The completed changes, in document order. */
  pieces: StreamPiece[];
  /** The original units the stream has passed: [0, reached). */
  reached: number;
  partial: StreamPartial | null;
}

/** One change as the backend streams it (StreamEvent::EditOp). */
export interface StreamOp {
  from: number;
  to: number;
  text: string;
  /** Its text is all in. */
  done: boolean;
}

/** What the reveal types out: the ops' texts one after another. */
export function opsText(ops: readonly StreamOp[]): string {
  return ops.map((op) => op.text).join("");
}

/** The layout once `shown` characters of `opsText(ops)` are on screen.
 *  `finished`: the call is whole and shown whole, so every original has
 *  been passed. */
export function layoutOps(
  units: readonly string[],
  ops: readonly StreamOp[],
  shown: number,
  finished: boolean,
): StreamLayout {
  const pieces: StreamPiece[] = [];
  let offset = 0;
  let reached = 0;
  for (const op of ops) {
    const end = offset + op.text.length;
    if (op.done && end <= shown) {
      pieces.push({
        kind: "change",
        start: op.from,
        end: op.to,
        before: units.slice(op.from, op.to).join(""),
        after: op.text,
      });
      reached = op.to;
      offset = end;
      continue;
    }
    const text = op.text.slice(0, Math.max(0, shown - offset)).trim();
    return {
      pieces,
      reached: op.from,
      partial: text
        ? { text, rewrites: op.to > op.from ? op.from : null, at: op.from }
        : null,
    };
  }
  return {
    pieces,
    reached: finished ? units.length : reached,
    partial: null,
  };
}

/** The originals with `ops` made, as the backend composes them. */
export function composeOps(
  units: readonly string[],
  ops: readonly StreamOp[],
): string {
  let out = "";
  let at = 0;
  for (const op of ops) {
    out += units.slice(at, op.from).join("");
    // The space or break the original had after it.
    const gap = units[op.to - 1]?.match(/\s*$/)?.[0] ?? "";
    out += op.text.trim() ? op.text.trim() + gap : "";
    at = op.to;
  }
  return out + units.slice(at).join("");
}

/** What a stopped rewrite keeps: the originals with its completed changes
 *  made; a change cut off leaves its original. Null when none completed. */
export function keptOps(
  units: readonly string[],
  ops: readonly StreamOp[],
): string | null {
  const done = ops.filter((op) => op.done);
  return done.length > 0 ? composeOps(units, done) : null;
}
