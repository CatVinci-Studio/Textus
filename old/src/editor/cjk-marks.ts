/**
 * Which of the punctuation marks Latin and East Asian text share (“ ” ‘ ’
 * … —) a Chinese, Japanese or Korean run owns, in one block's text. Unicode
 * gives each mark one code point for both, so its width is the face's: a
 * CJK run's marks are drawn full-width and a Latin run's half-width, judged
 * per run, not per document (cjk-marks-plugin.ts draws them).
 *
 * A mark belongs to the run it opens or closes: an opening quote to the
 * text after it, a closing quote, an ellipsis or a dash to the text before
 * it; across digits and other marks but not a space, to the other side
 * when its own has no letters there. A mark between nothing but those is
 * Latin.
 */

/** The shared marks: — ‘ ’ “ ” … */
const SHARED = new Set("—‘’“”…");
const ANY_SHARED = /[—‘’“”…]/;
const OPENING = new Set("‘“");

const NEUTRAL = 0;
const CJK = 1;
const LATIN = 2;
/** Ends a look for a run: CJK text sets its marks without spaces, so a
 *  mark spaced from a run is set as Latin text's are. */
const SPACE = 3;

/** Han, kana, Hangul, Bopomofo, and the CJK and full-width punctuation. */
const CJK_RANGES: readonly [number, number][] = [
  [0x1100, 0x11ff],
  [0x2e80, 0x2fff],
  [0x3000, 0x9fff],
  [0xa960, 0xa97f],
  [0xac00, 0xd7ff],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xffef],
  [0x20000, 0x3ffff],
];
const LETTER = /\p{L}/u;

function sideOf(code: number, ch: string): number {
  if (code <= 0x20 || code === 0xa0) return SPACE;
  if (code < 0x80)
    return (code | 0x20) >= 0x61 && (code | 0x20) <= 0x7a ? LATIN : NEUTRAL;
  for (const [from, to] of CJK_RANGES)
    if (code >= from && code <= to) return CJK;
  return LETTER.test(ch) ? LATIN : NEUTRAL;
}

/** The [from, to) ranges of `text` that are shared marks a CJK run owns,
 *  consecutive ones merged. */
export function cjkMarks(text: string): [number, number][] {
  if (!ANY_SHARED.test(text)) return [];
  const n = text.length;
  const side = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const code = text.codePointAt(i)!;
    const wide = code > 0xffff;
    side[i] = sideOf(code, wide ? text.slice(i, i + 2) : text[i]);
    if (wide) side[i + 1] = side[i++];
  }
  // The side of the first letter at or after each index, short of a space.
  const after = new Uint8Array(n + 1);
  for (let i = n - 1; i >= 0; i--)
    after[i] = side[i] === SPACE ? NEUTRAL : side[i] || after[i + 1];
  const out: [number, number][] = [];
  let before = NEUTRAL;
  for (let i = 0; i < n; i++) {
    if (side[i]) {
      before = side[i] === SPACE ? NEUTRAL : side[i];
      continue;
    }
    const ch = text[i];
    if (!SHARED.has(ch)) continue;
    const [own, other] = OPENING.has(ch)
      ? [after[i + 1], before]
      : [before, after[i + 1]];
    if ((own || other) !== CJK) continue;
    const last = out[out.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else out.push([i, i + 1]);
  }
  return out;
}
