/** How alike two sentences are, the same way for CJK and for spaced scripts. */
import { BoundedCache } from "../../../platform/utils/bounded-cache";

/** Character bigrams (single characters for one-character text), for a
 *  similarity that works the same for CJK and for spaced scripts. */
function bigrams(text: string): Map<string, number> {
  const known = bigramCache.get(text);
  if (known) return known;
  const chars = [...text.replace(/\s+/g, " ").trim().toLowerCase()];
  const grams = new Map<string, number>();
  const add = (g: string) => grams.set(g, (grams.get(g) ?? 0) + 1);
  if (chars.length < 2) chars.forEach(add);
  for (let k = 0; k + 1 < chars.length; k++) add(chars[k] + chars[k + 1]);
  // The alignment compares the same sentences (and pairs of them) many
  // times over - and again for every sentence a streaming rewrite adds.
  bigramCache.set(text, grams);
  return grams;
}

const bigramCache = new BoundedCache<string, Map<string, number>>({
  name: "AI: sentence bigrams",
  maxBytes: 8 * 1024 * 1024,
  // The text, and each bigram with its count as a map entry.
  weigh: (text, grams) => text.length * 2 + grams.size * 40,
});

/** Dice similarity of two texts' bigrams, 0..1. */
export function similarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  let total = 0;
  let shared = 0;
  for (const n of x.values()) total += n;
  for (const [g, n] of y) {
    total += n;
    shared += Math.min(n, x.get(g) ?? 0);
  }
  return total === 0 ? 0 : (2 * shared) / total;
}

/** Below this, two sentences are not the same sentence rewritten. */
export const MATCH = 0.25;
