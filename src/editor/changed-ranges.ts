import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { Transaction } from "@milkdown/kit/prose/state";
import { AttrStep, type StepMap } from "@milkdown/kit/prose/transform";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { nodesBetween } from "./top-level-blocks";

/** One step's map, as the fast paths below read it: where its first range
 *  starts, and for a single range its old end and how much it adds. */
interface MapShape {
  start: number;
  /** Null unless the map has exactly one range. */
  one: { end: number; oldSize: number; delta: number } | null;
}

function shapeOf(map: StepMap): MapShape | null {
  const ranges: [number, number, number][] = [];
  map.forEach((oldStart, oldEnd, newStart, newEnd) =>
    ranges.push([oldStart, oldEnd, newEnd - newStart]),
  );
  if (ranges.length === 0) return null;
  const [start, end, newSize] = ranges[0];
  const oldSize = end - start;
  return {
    start,
    one: ranges.length > 1 ? null : { end, oldSize, delta: newSize - oldSize },
  };
}

/**
 * Maps a position written by step `i` through the steps after it, as
 * `tr.mapping.slice(i + 1).map(pos, assoc)` does. That alone costs every
 * later step for every step: a Replace All of 35,000 matches (and its undo)
 * spent over a minute here, in each plugin that asks. Two orders cover
 * those, in one pass: later steps all after the position leave it where it
 * is (writing forward, an undo of steps written last first); later steps
 * each wholly before the one before them shift it by what they add
 * (writing last first). Anything else is mapped step by step.
 */
function laterMapper(tr: Transaction) {
  const { maps } = tr.mapping;
  const shapes = maps.map((map) => shapeOf(map as StepMap));
  const n = maps.length;
  // For each index, over the steps from it on that change anything: the
  // first of them, the least start, whether each lies wholly before the
  // one before it, and what they add.
  const first = new Array<number>(n + 1).fill(-1);
  const leastStart = new Array<number>(n + 1).fill(Infinity);
  const descending = new Array<boolean>(n + 1).fill(true);
  const added = new Array<number>(n + 1).fill(0);
  for (let j = n - 1; j >= 0; j--) {
    const shape = shapes[j];
    if (!shape) {
      first[j] = first[j + 1];
      leastStart[j] = leastStart[j + 1];
      descending[j] = descending[j + 1];
      added[j] = added[j + 1];
      continue;
    }
    const next = first[j + 1] < 0 ? null : shapes[first[j + 1]]!;
    first[j] = j;
    leastStart[j] = Math.min(shape.start, leastStart[j + 1]);
    added[j] = (shape.one?.delta ?? 0) + added[j + 1];
    descending[j] =
      !!shape.one &&
      (!next ||
        (descending[j + 1] && !!next.one && before(next.one, shape.start)));
  }
  return (i: number, pos: number, assoc: number): number => {
    const k = first[i + 1];
    if (k < 0 || pos < leastStart[i + 1]) return pos;
    const shape = shapes[k]!;
    if (descending[k] && before(shape.one!, pos)) return pos + added[k];
    return tr.mapping.slice(i + 1).map(pos, assoc);
  };
}

/** Whether a single-range map moves `pos` by exactly what it adds, whichever
 *  side `pos` keeps: its range ends before `pos`, or at it having removed
 *  something (an insertion at `pos` would depend on the side). */
const before = (one: { end: number; oldSize: number }, pos: number) =>
  one.end < pos || (one.end === pos && one.oldSize > 0);

/** The ranges of the transaction's new document that its steps wrote,
 *  each mapped through the steps after it. An attribute step (a code
 *  block's language) maps nothing, so its node counts. */
export function changedRanges(tr: Transaction): [number, number][] {
  const ranges: [number, number][] = [];
  const later = laterMapper(tr);
  tr.mapping.maps.forEach((map, i) => {
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) =>
      ranges.push([later(i, newStart, -1), later(i, newEnd, 1)]),
    );
    const step = tr.steps[i];
    if (step instanceof AttrStep)
      ranges.push([later(i, step.pos, 1), later(i, step.pos + 1, -1)]);
  });
  return ranges;
}

/** The ranges `trs` (an appendTransaction's, or those of them in `only`)
 *  wrote, in the last one's document. */
export function changedRangesOf(
  trs: readonly Transaction[],
  only: readonly Transaction[] = trs,
): [number, number][] {
  const ranges: [number, number][] = [];
  const size = trs.length ? trs[trs.length - 1].doc.content.size : 0;
  trs.forEach((tr, t) => {
    if (!only.includes(tr)) return;
    for (let [from, to] of changedRanges(tr)) {
      for (const later of trs.slice(t + 1)) {
        from = later.mapping.map(from, -1);
        to = later.mapping.map(to, 1);
      }
      ranges.push([Math.min(from, size), Math.min(to, size)]);
    }
  });
  return ranges;
}

/** The top-level blocks of `doc` that the ranges touch (or end beside),
 *  as [from, to], in document order and each once. */
export function touchedBlocks(
  doc: ProseNode,
  ranges: readonly (readonly [number, number])[],
): [number, number][] {
  const size = doc.content.size;
  const blocks = new Map<number, number>();
  // From each range's first block: a walk from the top per range cost a
  // Replace All of 35,000 matches half a second in each plugin that asks.
  for (const [from, to] of ranges)
    nodesBetween(
      doc,
      Math.max(0, Math.min(from, to) - 1),
      Math.min(size, Math.max(from, to) + 1),
      (node, pos) => {
        blocks.set(pos, pos + node.nodeSize);
        return false;
      },
    );
  return [...blocks].sort((a, b) => a[0] - b[0]);
}

/** Past this many steps, mapping each changed range back through all of
 *  them costs more than looking at everything between the first and last
 *  change: a Replace All of thousands. */
const MANY_STEPS = 64;

/** `after` (changedRanges) in the document `tr` started from. Past
 *  MANY_STEPS, the one range from its first change to its last: wider,
 *  which can only find more, and finding a node only draws it again. */
function rangesBefore(
  tr: Transaction,
  after: readonly [number, number][],
): (readonly [number, number])[] {
  if (tr.steps.length <= MANY_STEPS) {
    const back = tr.mapping.invert();
    return after.map(([from, to]) => [back.map(from, -1), back.map(to, 1)]);
  }
  const start = tr.before.content.findDiffStart(tr.doc.content);
  if (start === null) return [];
  const end = tr.before.content.findDiffEnd(tr.doc.content)!.a;
  return [[Math.min(start, end), Math.max(start, end)]];
}

/** Whether the blocks `tr` touched hold a node that `match`es, before or
 *  after it: an edit elsewhere leaves such nodes' decorations as mapped. */
export function touchesNode(
  tr: Transaction,
  match: (node: ProseNode) => boolean,
): boolean {
  const after = changedRanges(tr);
  const before = rangesBefore(tr, after);
  const holds = (
    doc: ProseNode,
    ranges: readonly (readonly [number, number])[],
  ) =>
    touchedBlocks(doc, ranges).some(([from, to]) => {
      let found = false;
      nodesBetween(doc, from, to, (node) => {
        if (found || match(node)) found = true;
        return !found && !node.isTextblock;
      });
      return found;
    });
  return holds(tr.doc, after) || holds(tr.before, before);
}

/** Whether `deco` is one of those drawn for the node at [from, to]: they
 *  lie inside it, but a widget at its very start is the node before's (a
 *  node's widget sits at its end, side -1 or 1). */
export function drawnFor(deco: Decoration, from: number, to: number): boolean {
  return deco.from >= from && deco.to <= to && deco.to > from;
}

/**
 * `set`, with what it holds in each of `blocks` (top-level blocks, as
 * touchedBlocks gives them) drawn again: every node in them `match`es,
 * through `decorate`, which has to draw inside the node.
 */
export function redrawBlocks(
  set: DecorationSet,
  doc: ProseNode,
  blocks: readonly [number, number][],
  match: (node: ProseNode) => boolean,
  decorate: (node: ProseNode, pos: number) => Decoration[],
): DecorationSet {
  if (blocks.length === 0) return set;
  const stale: Decoration[] = [];
  const fresh: Decoration[] = [];
  for (const [from, to] of blocks) {
    for (const deco of set.find(from, to))
      if (drawnFor(deco, from, to)) stale.push(deco);
    nodesBetween(doc, from, to, (node, pos) => {
      if (!match(node)) return true;
      fresh.push(...decorate(node, pos));
      return false;
    });
  }
  return set.remove(stale).add(doc, fresh);
}

/**
 * Keeps per-node decorations in step with an edit for the cost of what it
 * touched. Whole top-level blocks are redrawn, so a code block turned into a
 * paragraph drops its token decorations.
 */
export function redecorateChanged(
  set: DecorationSet,
  tr: Transaction,
  match: (node: ProseNode) => boolean,
  decorate: (node: ProseNode, pos: number) => Decoration[],
): DecorationSet {
  if (!tr.docChanged) return set;
  return redrawBlocks(
    set.map(tr.mapping, tr.doc),
    tr.doc,
    touchedBlocks(tr.doc, changedRanges(tr)),
    match,
    decorate,
  );
}

/** Every node `match`es in `doc`, drawn with `decorate`. */
export function decorateAll(
  doc: ProseNode,
  match: (node: ProseNode) => boolean,
  decorate: (node: ProseNode, pos: number) => Decoration[],
): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!match(node)) return true;
    decorations.push(...decorate(node, pos));
    return false;
  });
  return DecorationSet.create(doc, decorations);
}
