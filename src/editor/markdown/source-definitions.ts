import { serializerCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { readBlocks, type SaveMemo } from "./source-parts";

/**
 * The document's link and footnote definitions, which saving and the
 * preview read a changed piece back with: a `[ref]` is a link only where
 * `[ref]: url` is somewhere in the file. Read with only the definitions a text could
 * refer to (its label appears in it) and the first one, which stands in for
 * them all where the text would swallow what follows it (an open fence):
 * the blocks it reads as are the same, and a long document's hundreds of
 * footnotes aren't parsed again at every save.
 */
export interface Definitions {
  /** All of them, as one text: what memos compare. */
  text: string;
  /** Each definition (or changed run holding some) with the labels its
   *  lines define; none known: always read with. */
  parts: { text: string; labels: string[] }[];
}

// Any indent: a definition inside a footnote's body is the whole file's too.
const LABEL = /^[ \t]*\[\^?((?:\\.|[^\\\]])+)\]:/gm;

/** Whitespace runs as one space, case folded: micromark's label matching,
 *  applied to a whole text keeps every label referred to in it a substring. */
const folded = (text: string) =>
  text
    .replace(/[\t\n\r ]+/g, " ")
    .toLowerCase()
    .toUpperCase();

/** Each definition text's labels, read once: a long document's every save
 *  goes through all of them. */
const labelsOf = new Map<string, string[]>();
const MOST_LABELS = 20_000;

function labels(text: string): string[] {
  let found = labelsOf.get(text);
  if (!found) {
    found = [...text.matchAll(LABEL)].map((m) => folded(m[1]).trim());
    if (labelsOf.size >= MOST_LABELS) labelsOf.clear();
    labelsOf.set(text, found);
  }
  return found;
}

export function definitionsFrom(texts: string[]): Definitions {
  return {
    text: texts.join("\n\n"),
    parts: texts.map((text) => ({ text, labels: labels(text) })),
  };
}

/** Link and footnote definition blocks. */
export function isDefinition(node: ProseNode): boolean {
  if (node.type.name === "footnote_definition") return true;
  return (
    node.type.name === "paragraph" &&
    node.childCount === 1 &&
    node.firstChild!.type.name === "link_definition"
  );
}

/** The definitions in `doc` as the serializer writes them, each written
 *  once for as long as its node stays the same. */
export function definitionsOf(
  ctx: Ctx,
  memo: SaveMemo,
  doc: ProseNode,
  offsets: number[],
): Definitions {
  const texts: string[] = [];
  doc.forEach((node, _offset, j) => {
    if (!isDefinition(node)) return;
    let text = memo.definitions.get(node);
    if (text === undefined) {
      const end = j + 1 < doc.childCount ? offsets[j + 1] : doc.content.size;
      text = ctx.get(serializerCtx)(doc.cut(offsets[j], end)).trim();
      memo.definitions.set(node, text);
    }
    texts.push(text);
  });
  return definitionsFrom(texts);
}

/** Which parts define each label, the label lengths there are, and the
 *  parts every text is read with (the first, and those with no label). */
interface LabelIndex {
  byLabel: Map<string, number[]>;
  lengths: number[];
  always: number[];
}

const indexes = new WeakMap<Definitions, LabelIndex>();

function indexOf(definitions: Definitions): LabelIndex {
  let index = indexes.get(definitions);
  if (index) return index;
  const byLabel = new Map<string, number[]>();
  const always: number[] = [];
  definitions.parts.forEach((part, k) => {
    if (k === 0 || !part.labels.length) always.push(k);
    for (const label of part.labels) {
      const parts = byLabel.get(label);
      if (parts) parts.push(k);
      else byLabel.set(label, [k]);
    }
  });
  const lengths = [...new Set([...byLabel.keys()].map((l) => l.length))];
  index = { byLabel, lengths, always };
  indexes.set(definitions, index);
  return index;
}

/** The definitions `text` is read with: those whose label it refers to,
 *  and the first, all in their order. A label is referred to as a whole
 *  bracket's text (`[label]`, `[text][label]`, `[^label]`): looked up there,
 *  not searched for through the text once per definition, which a Replace
 *  All's thousands of joins over a long document's footnotes took seconds
 *  at. */
export function definitionsFor(text: string, definitions: Definitions): string {
  const { byLabel, lengths, always } = indexOf(definitions);
  const own = folded(text);
  const picked = new Set(always);
  for (let at = own.indexOf("["); at >= 0; at = own.indexOf("[", at + 1)) {
    let from = at + 1;
    if (own[from] === "^") from++;
    if (own[from] === " ") from++;
    for (const length of lengths) {
      // A whole label: its bracket closes after it.
      const end = from + length;
      if ((own[end] === " " ? own[end + 1] : own[end]) !== "]") continue;
      for (const k of byLabel.get(own.slice(from, end)) ?? []) picked.add(k);
    }
  }
  return [...picked]
    .sort((a, b) => a - b)
    .map((k) => definitions.parts[k].text)
    .join("\n\n");
}

/** `text` read with the definitions it needs: all its blocks, and how many
 *  of them at the end are the definitions'. */
export function readWith(
  ctx: Ctx,
  memo: SaveMemo,
  text: string,
  definitions: Definitions,
): { read: ProseNode[]; count: number } {
  if (!definitions.parts.length)
    return { read: readBlocks(ctx, text), count: 0 };
  const suffix = definitionsFor(text, definitions);
  let count = memo.counts.get(suffix);
  if (count === undefined) {
    count = readBlocks(ctx, suffix).length;
    if (memo.counts.size > 64) memo.counts.clear();
    memo.counts.set(suffix, count);
  }
  return { read: readBlocks(ctx, `${text}\n\n${suffix}`), count };
}
