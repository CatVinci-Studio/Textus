import { Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import type { Node } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";
import { afterComposition } from "../platform/utils/ime";

/**
 * The language a document's text is written in, by its characters, for the
 * `lang` the fonts follow: Han, kana and Hangul each have their own faces
 * (直 differs between Chinese and Japanese), and the interface's language
 * says nothing of a document's. Kept as counts, changed by each step's
 * ranges, so a keystroke reads only what it changed.
 */
export interface ScriptCounts {
  latin: number;
  han: number;
  kana: number;
  hangul: number;
  /** Han characters written only in Simplified, or only in Traditional. */
  simplified: number;
  traditional: number;
}

/** Frequent characters that differ between the two Chinese scripts. */
const SIMPLIFIED = new Set(
  "们这说国来时会为个对过还没发后经开关长门问见现实东车书学热头简体",
);
const TRADITIONAL = new Set(
  "們這說國來時會為個對過還沒發後經開關長門問見現實東車書學熱頭簡體",
);

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;
const LATIN = /\p{Script=Latin}/u;

export const NO_TEXT: ScriptCounts = {
  latin: 0,
  han: 0,
  kana: 0,
  hangul: 0,
  simplified: 0,
  traditional: 0,
};

export function countScripts(text: string, sign = 1, into = { ...NO_TEXT }) {
  for (const ch of text) {
    if (LATIN.test(ch)) into.latin += sign;
    else if (KANA.test(ch)) into.kana += sign;
    else if (HANGUL.test(ch)) into.hangul += sign;
    else if (HAN.test(ch)) {
      into.han += sign;
      if (SIMPLIFIED.has(ch)) into.simplified += sign;
      else if (TRADITIONAL.has(ch)) into.traditional += sign;
    }
  }
  return into;
}

/**
 * The text's language when an East Asian script has the most characters,
 * else none (the interface's applies). Kana make Han Japanese; Hangul is
 * Korean; Han alone is Chinese, Traditional when its own characters
 * outnumber Simplified ones.
 */
export function textLang(c: ScriptCounts): string | null {
  const japanese = c.kana > 0 ? c.kana + c.han : 0;
  const chinese = c.kana > 0 ? 0 : c.han;
  const [lang, count] = (
    [
      ["ja", japanese],
      ["ko", c.hangul],
      ["zh", chinese],
    ] as const
  ).reduce((a, b) => (b[1] > a[1] ? b : a));
  if (count === 0 || count <= c.latin) return null;
  if (lang !== "zh") return lang;
  return c.traditional > c.simplified ? "zh-Hant" : "zh-Hans";
}

/** Script counts of the prose in the textblocks `ranges` meet, edges and
 *  all, each block once. Code is not prose: a block of it counts nothing. */
function proseIn(
  doc: Node,
  ranges: readonly (readonly [number, number])[],
  sign: number,
  into: ScriptCounts,
) {
  const seen = new Set<number>();
  const size = doc.content.size;
  for (const [from, to] of ranges)
    doc.nodesBetween(
      Math.max(0, from - 1),
      Math.min(size, to + 1),
      (node, pos) => {
        if (!node.isTextblock) return true;
        if (!seen.has(pos) && !node.type.spec.code)
          countScripts(node.textContent, sign, into);
        seen.add(pos);
        return false;
      },
    );
  return into;
}

/** The prose of `from`..`to` when both lie in one textblock, a character
 *  more at each side (a surrogate pair half replaced); null when they don't. */
function textInside(doc: Node, from: number, to: number): string | null {
  const $from = doc.resolve(from);
  const { parent } = $from;
  const start = $from.start();
  const size = parent.content.size;
  if (!parent.isTextblock || to > start + size) return null;
  if (parent.type.spec.code) return "";
  return parent.textBetween(
    Math.max(0, from - start - 1),
    Math.min(size, to - start + 1),
  );
}

/** Counts after `tr`. A step inside a textblock counts what it changed; one
 *  that splits, joins or wraps counts the textblocks it met whole, out and
 *  back as it left them. A block no step met is the same before and after. */
function counted(tr: Transaction, counts: ScriptCounts): ScriptCounts {
  const next = { ...counts };
  tr.mapping.maps.forEach((map, i) => {
    const was = tr.docs[i];
    const now = tr.docs[i + 1] ?? tr.doc;
    const before: [number, number][] = [];
    const after: [number, number][] = [];
    map.forEach((oldStart, oldEnd, newStart, newEnd) => {
      before.push([oldStart, oldEnd]);
      after.push([newStart, newEnd]);
    });
    if (before.length === 1) {
      const out = textInside(was, ...before[0]);
      const back = out === null ? null : textInside(now, ...after[0]);
      if (out !== null && back !== null) {
        countScripts(out, -1, next);
        countScripts(back, 1, next);
        return;
      }
    }
    proseIn(was, before, -1, next);
    proseIn(now, after, 1, next);
  });
  return next;
}

/** How many characters back `lang` (null: Latin, the interface's). */
function weight(c: ScriptCounts, lang: string | null): number {
  if (lang === null) return c.latin;
  if (lang === "ja") return c.kana > 0 ? c.kana + c.han : 0;
  if (lang === "ko") return c.hangul;
  return c.kana > 0 ? 0 : c.han;
}

const isChinese = (lang: string | null) => !!lang?.startsWith("zh");
const variant = (c: ScriptCounts, lang: string | null) =>
  lang === "zh-Hant" ? c.traditional : c.simplified;

/**
 * The `lang` after counts change from `before` to `c`, from `current`:
 * another script (or the other Chinese) takes over only once it leads by a
 * quarter, so a document balanced between two keeps its fonts while the
 * writer types either. A `lang` that had no text behind it before the
 * change (an empty document pasted into) holds nothing back.
 */
export function nextLang(
  c: ScriptCounts,
  current: string | null,
  before: ScriptCounts = c,
) {
  const next = textLang(c);
  if (next === current) return current;
  const by = isChinese(current) && isChinese(next) ? variant : weight;
  const held = by(c, current);
  if (held === 0 || by(before, current) === 0) return next;
  return by(c, next) * 4 > held * 5 ? next : current;
}

export interface TextLang {
  counts: ScriptCounts;
  lang: string | null;
}

export const textLangKey = new PluginKey<TextLang>("text-lang");

/**
 * `lang` on the editor from what its text is written in. The counts follow
 * every edit, but `lang` is decided only on settled text: an open
 * composition's preedit is pinyin or romaji, not the text, and a change of
 * `lang` restyles the whole document under it.
 */
export const textLangPlugin = $prose(
  () =>
    new Plugin<TextLang>({
      key: textLangKey,
      state: {
        init: (_, { doc }) => {
          const counts = proseIn(doc, [[0, doc.content.size]], 1, {
            ...NO_TEXT,
          });
          return { counts, lang: textLang(counts) };
        },
        apply: (tr, prev) => {
          const counts = tr.docChanged ? counted(tr, prev.counts) : prev.counts;
          const lang = tr.getMeta("composition")
            ? prev.lang
            : nextLang(counts, prev.lang, prev.counts);
          return counts === prev.counts && lang === prev.lang
            ? prev
            : { counts, lang };
        },
      },
      props: {
        attributes(state): Record<string, string> {
          const lang = textLangKey.getState(state)?.lang;
          return lang ? { lang } : {};
        },
        handleDOMEvents: {
          compositionend: (view) => {
            afterComposition(() => {
              if (view.isDestroyed) return;
              const held = textLangKey.getState(view.state);
              if (held && nextLang(held.counts, held.lang) !== held.lang)
                view.dispatch(view.state.tr.setMeta(textLangKey, "settle"));
            });
            return false;
          },
        },
      },
    }),
);
