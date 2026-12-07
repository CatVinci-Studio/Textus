import type { Ctx } from "@milkdown/kit/ctx";
import { Mark, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { parseBlocks } from "./markdown/source-parts";
import { withDocumentHeadingIds } from "./markdown/heading-id-plugin";
import {
  definitionsFor,
  definitionsFrom,
  type Definitions,
} from "./markdown/source-definitions";

/**
 * The preview's text read into a document a piece at a time: a keystroke
 * in a long document changes one block, and reading the whole file again
 * for it took seconds. Only the top-level blocks the change touches are
 * read again, with one unchanged block either side for context, and with
 * the definitions they could refer to (a link or footnote anywhere is read
 * by its definition). Anything whose reading could reach further (a
 * definition added, changed or taken away; a definition-like line inside
 * another block; a block that comes out differently beside the change, as
 * an unclosed fence swallows what follows) is read whole.
 */

/** One top-level piece of the text (a root child of the Markdown tree)
 *  and how many of the document's blocks it became. */
interface Unit {
  start: number;
  end: number;
  count: number;
}

export interface PreviewParse {
  text: string;
  doc: ProseNode;
  units: readonly Unit[];
  /** Its top-level link and footnote definitions, which blocks anywhere
   *  are read by; null when a line that looks like one lies inside another
   *  block (reading by pieces could miss what it does). */
  definitions: Definitions | null;
}

/** A link reference or footnote definition opening a line. */
const DEFINITION = /^ {0,3}\[[^\]\n]+\]:/m;
const DEFINITIONS = new RegExp(DEFINITION.source, "gm");
const STARTS_DEFINITION = new RegExp(DEFINITION.source);
const definitionLines = (text: string) => text.match(DEFINITIONS)?.length ?? 0;

/** The texts of the units that are definitions. */
function definitionTexts(text: string, units: readonly Unit[]): string[] {
  return units
    .map((u) => text.slice(u.start, u.end))
    .filter((t) => STARTS_DEFINITION.test(t));
}

/** `text` read whole; null where the tree gives no positions to piece by. */
export function parseWhole(ctx: Ctx, text: string): PreviewParse | null {
  const parsed = parseBlocks(ctx, text);
  const units: Unit[] = [];
  for (const child of parsed.children) {
    if (child.start === null || child.end === null) return null;
    units.push({
      start: child.start,
      end: child.end,
      count: child.blocks.length,
    });
  }
  const own = definitionTexts(text, units);
  const lines = own.reduce((n, t) => n + definitionLines(t), 0);
  return {
    text,
    doc: withDocumentHeadingIds(parsed.doc),
    units,
    definitions: definitionLines(text) === lines ? definitionsFrom(own) : null,
  };
}

/** `text` read as `was` changed into it, only the blocks around the change
 *  read again; null where it must be read whole (parseWhole). */
export function parseChange(
  ctx: Ctx,
  was: PreviewParse,
  text: string,
): PreviewParse | null {
  const old = was.text;
  if (old === text) return was;
  const { units } = was;
  const { definitions } = was;
  if (!definitions || units.length === 0) return null;
  // The changed stretch: [from, oldTo) in the old text, [from, newTo) now.
  const most = Math.min(old.length, text.length);
  let from = 0;
  while (from < most && old.charCodeAt(from) === text.charCodeAt(from)) from++;
  let same = 0;
  while (
    same < most - from &&
    old.charCodeAt(old.length - 1 - same) ===
      text.charCodeAt(text.length - 1 - same)
  )
    same++;
  const oldTo = old.length - same;
  const newTo = text.length - same;
  if (
    DEFINITION.test(lineAround(old, from, oldTo)) ||
    DEFINITION.test(lineAround(text, from, newTo))
  )
    return null;
  // The units it touches, and one untouched either side.
  let first = units.findIndex((u) => u.end >= from);
  if (first < 0) first = units.length;
  let last = units.length - 1;
  while (last >= 0 && units[last]!.start > oldTo) last--;
  const lo = Math.max(0, Math.min(first, last + 1) - 1);
  const hi = Math.min(units.length - 1, Math.max(last, first - 1) + 1);
  const start = lo === 0 ? 0 : units[lo]!.start;
  const oldEnd = hi === units.length - 1 ? old.length : units[hi + 1]!.start;
  const delta = text.length - old.length;
  const pieceText = text.slice(start, oldEnd + delta);
  const suffix = definitions.parts.length
    ? definitionsFor(pieceText, definitions)
    : "";
  const piece = parseBlocks(
    ctx,
    suffix ? `${pieceText}\n\n${suffix}` : pieceText,
  );
  const read: Unit[] = [];
  // Its unchanged ends are put back as they were (sameEdge), so only the
  // blocks the change touched are new nodes, drawn again.
  const blocks: ProseNode[] = [];
  for (const child of piece.children) {
    if (child.start === null || child.end === null) return null;
    // The definitions read after it: not the piece's own.
    if (child.start >= pieceText.length) break;
    if (child.end > pieceText.length) return null;
    read.push({
      start: start + child.start,
      end: start + child.end,
      count: child.blocks.length,
    });
    blocks.push(...child.blocks);
  }
  // The blocks before and after: where the piece meets them, its own first
  // and last blocks (unchanged text) must read as they did, or the change
  // reached past them.
  // The same definitions in it as before, word for word: one added,
  // changed or gone would change blocks anywhere.
  const then = definitionTexts(old, units.slice(lo, hi + 1));
  const now = definitionTexts(text, read);
  if (then.length !== now.length || then.some((t, i) => t !== now[i]))
    return null;
  const before = blocksBefore(units, lo);
  const after = blocksBefore(units, hi + 1);
  if (lo > 0 && !sameEdge(was.doc, units[lo]!, before, read[0], blocks, 0, 0))
    return null;
  if (hi < units.length - 1) {
    const end = read.length - 1;
    const tail = blocks.length - (read[end]?.count ?? 0);
    if (
      !sameEdge(
        was.doc,
        units[hi]!,
        blocksBefore(units, hi),
        read[end],
        blocks,
        tail,
        delta,
      )
    )
      return null;
  }
  const kept = (lo2: number, hi2: number) => {
    const out: ProseNode[] = [];
    for (let i = lo2; i < hi2; i++) out.push(was.doc.child(i));
    return out;
  };
  const nodes = [
    ...kept(0, before),
    ...blocks,
    ...kept(after, was.doc.childCount),
  ];
  if (nodes.length === 0) return null;
  // Ids number repeated headings through the whole document: given anew,
  // they keep every block whose id stays as it was.
  return {
    text,
    doc: withDocumentHeadingIds(was.doc.type.create(was.doc.attrs, nodes)),
    units: [
      ...units.slice(0, lo),
      ...read,
      ...units
        .slice(hi + 1)
        .map((u) => ({ ...u, start: u.start + delta, end: u.end + delta })),
    ],
    definitions,
  };
}

/** The places the split view's two sides share (split-follow): where in
 *  the text each top-level block starting a unit was read from, and which
 *  block it is - and in a table each row, a line in the text and a row of
 *  cells drawn, so the two sides keep to the same row through a tall one.
 *  Units read into no block (definitions) have none. */
export interface Places {
  offsets: number[];
  blocks: number[];
  /** The table row each place is, 0 for its block's own top. */
  rows: number[];
}

const placesOf = new WeakMap<PreviewParse, Places>();

export function placesIn(parse: PreviewParse): Places {
  let made = placesOf.get(parse);
  if (made) return made;
  made = { offsets: [], blocks: [], rows: [] };
  let block = 0;
  for (const unit of parse.units) {
    if (unit.count > 0) {
      made.offsets.push(unit.start);
      made.blocks.push(block);
      made.rows.push(0);
      const node = parse.doc.child(block);
      if (unit.count === 1 && node.type.name === "table")
        tableRows(parse.text, unit, node.childCount, block, made);
    }
    block += unit.count;
  }
  placesOf.set(parse, made);
  return made;
}

/** A table's rows after its header, each a line after the header and its
 *  delimiter line - when its lines are its rows and nothing else. */
function tableRows(
  text: string,
  unit: Unit,
  rows: number,
  block: number,
  into: Places,
) {
  const lines = text.slice(unit.start, unit.end).split("\n");
  if (lines.length !== rows + 1) return;
  let at = unit.start + lines[0]!.length + 1 + lines[1]!.length + 1;
  for (let row = 1; row < rows; row++) {
    into.offsets.push(at);
    into.blocks.push(block);
    into.rows.push(row);
    at += lines[row + 1]!.length + 1;
  }
}

/** The lines the stretch [from, to) lies on, whole. */
function lineAround(text: string, from: number, to: number): string {
  const start = text.lastIndexOf("\n", from - 1) + 1;
  const end = text.indexOf("\n", to);
  return text.slice(start, end < 0 ? text.length : end);
}

/** How many of the document's blocks the units before `index` became. */
function blocksBefore(units: readonly Unit[], index: number): number {
  let n = 0;
  for (let i = 0; i < index; i++) n += units[i]!.count;
  return n;
}

/** An unchanged unit read again as it was: at the same place (moved by
 *  `delta`), into the same blocks - which then take back the nodes they
 *  had in `doc`, from `from` in `blocks`. */
function sameEdge(
  doc: ProseNode,
  unit: Unit,
  at: number,
  again: Unit | undefined,
  blocks: ProseNode[],
  from: number,
  delta: number,
): boolean {
  if (
    !again ||
    again.start !== unit.start + delta ||
    again.end !== unit.end + delta ||
    again.count !== unit.count
  )
    return false;
  for (let i = 0; i < unit.count; i++)
    if (!sameRead(blocks[from + i]!, doc.child(at + i))) return false;
  for (let i = 0; i < unit.count; i++) blocks[from + i] = doc.child(at + i);
  return true;
}

/** The same block as read from the text: a heading's id, which the whole
 *  document numbers (withDocumentHeadingIds), left aside. */
function sameRead(a: ProseNode, b: ProseNode): boolean {
  if (a.eq(b)) return true;
  if (
    a.type !== b.type ||
    a.isText ||
    a.childCount !== b.childCount ||
    !Mark.sameSet(a.marks, b.marks)
  )
    return false;
  const heading = a.type.name === "heading";
  for (const key of Object.keys(a.attrs))
    if (
      !(heading && key === "id") &&
      JSON.stringify(a.attrs[key]) !== JSON.stringify(b.attrs[key])
    )
      return false;
  for (let i = 0; i < a.childCount; i++)
    if (!sameRead(a.child(i), b.child(i))) return false;
  return true;
}
