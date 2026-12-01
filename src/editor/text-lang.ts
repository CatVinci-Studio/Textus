import { Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import type { Node } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";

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

const text = (doc: Node, from: number, to: number) =>
  doc.textBetween(from, to, "\n", " ");

function counted(tr: Transaction, counts: ScriptCounts): ScriptCounts {
  const next = { ...counts };
  tr.mapping.maps.forEach((map, i) => {
    const before = tr.docs[i];
    const after = tr.docs[i + 1] ?? tr.doc;
    map.forEach((oldStart, oldEnd, newStart, newEnd) => {
      countScripts(text(before, oldStart, oldEnd), -1, next);
      countScripts(text(after, newStart, newEnd), 1, next);
    });
  });
  return next;
}

export const textLangKey = new PluginKey<ScriptCounts>("text-lang");

/** `lang` on the editor from what its text is written in. */
export const textLangPlugin = $prose(
  () =>
    new Plugin<ScriptCounts>({
      key: textLangKey,
      state: {
        init: (_, { doc }) => countScripts(text(doc, 0, doc.content.size)),
        apply: (tr, counts) => (tr.docChanged ? counted(tr, counts) : counts),
      },
      props: {
        attributes(state): Record<string, string> {
          const lang = textLang(textLangKey.getState(state) ?? NO_TEXT);
          return lang ? { lang } : {};
        },
      },
    }),
);
