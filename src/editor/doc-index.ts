import type { Transaction } from "@milkdown/kit/prose/state";
import {
  AddMarkStep,
  AddNodeMarkStep,
  AttrStep,
  RemoveMarkStep,
  RemoveNodeMarkStep,
  type Step,
  type StepMap,
} from "@milkdown/kit/prose/transform";

/**
 * What a transaction wrote, worked out once for it and shared by every
 * plugin that asks (instead of each mapping each step's ranges by itself,
 * with its own cut-over past so many steps or ranges): the ranges of its
 * new document its steps wrote, and the same ranges in the document it
 * started from - each sorted, merged where they meet.
 *
 * The ranges so far live in a tree ordered by position, with a shift
 * waiting on each subtree. A step touches only the ranges that meet one
 * of its own: those fold into it, and everything after it is shifted in
 * one move on a subtree. So a transaction of n steps costs n log n, in
 * whatever order its steps write (a heading-id sync, a column's cells).
 */
export interface Written {
  /** In the transaction's new document. */
  after: readonly [number, number][];
  /** In the document it started from. */
  before: readonly [number, number][];
}

/** A step's own range: where it starts and ends in the document it is
 *  read from, and how long it is in the one it is read into. */
type Span = [start: number, end: number, size: number];

interface Node {
  from: number;
  to: number;
  /** Still to add to this node and everything under it. */
  shift: number;
  rank: number;
  left: Node | null;
  right: Node | null;
}

const written = new WeakMap<Transaction, Written>();

/** The ranges `tr` wrote (see Written), worked out once per transaction. */
export function writtenBy(tr: Transaction): Written {
  let found = written.get(tr);
  if (!found) {
    const maps = tr.mapping.maps as readonly StepMap[];
    const order = maps.map((_, i) => i);
    found = {
      after: sweep(order, (i) => spans(tr.steps[i], maps[i], false)),
      before: sweep(order.reverse(), (i) => spans(tr.steps[i], maps[i], true)),
    };
    written.set(tr, found);
  }
  return found;
}

/** What a step wrote, read forwards (or `back`). A mark or attribute step
 *  maps nothing, so its own span stands in. */
function spans(step: Step, map: StepMap, back: boolean): Span[] {
  const out: Span[] = [];
  map.forEach((oldStart, oldEnd, newStart, newEnd) =>
    out.push(
      back
        ? [newStart, newEnd, oldEnd - oldStart]
        : [oldStart, oldEnd, newEnd - newStart],
    ),
  );
  if (
    step instanceof AttrStep ||
    step instanceof AddNodeMarkStep ||
    step instanceof RemoveNodeMarkStep
  )
    out.push([step.pos, step.pos + 1, 1]);
  else if (step instanceof AddMarkStep || step instanceof RemoveMarkStep)
    out.push([step.from, step.to, step.to - step.from]);
  return out;
}

function sweep(order: readonly number[], spansOf: (i: number) => Span[]) {
  let seed = 0x9e3779b9;
  const rank = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };
  let root: Node | null = null;
  for (const i of order) {
    const own = spansOf(i);
    // Last first: what lies before a span is still in the step's own
    // positions while it is read, and what lies after is already moved.
    for (let k = own.length - 1; k >= 0; k--) {
      const [start, end, size] = own[k];
      const [before, rest] = split(root, (n) => n.to < start);
      const [met, after] = split(rest, (n) => n.from <= end);
      let from = start;
      let to = start + size;
      if (met) {
        const first = edge(met, "left");
        const last = edge(met, "right");
        if (first.from < start) from = first.from;
        if (last.to > end) to = last.to + size - (end - start);
      }
      if (after) after.shift += size - (end - start);
      const node: Node = {
        from,
        to,
        shift: 0,
        rank: rank(),
        left: null,
        right: null,
      };
      root = join(join(before, node), after);
    }
  }
  const out: [number, number][] = [];
  walk(root, out);
  return out;
}

function settle(node: Node) {
  if (!node.shift) return;
  node.from += node.shift;
  node.to += node.shift;
  if (node.left) node.left.shift += node.shift;
  if (node.right) node.right.shift += node.shift;
  node.shift = 0;
}

/** The tree's nodes in order, as the ones `goesLeft` holds for (a run at
 *  the start) and the rest. */
function split(
  node: Node | null,
  goesLeft: (node: Node) => boolean,
): [Node | null, Node | null] {
  if (!node) return [null, null];
  settle(node);
  if (goesLeft(node)) {
    const [l, r] = split(node.right, goesLeft);
    node.right = l;
    return [node, r];
  }
  const [l, r] = split(node.left, goesLeft);
  node.left = r;
  return [l, node];
}

function join(a: Node | null, b: Node | null): Node | null {
  if (!a) return b;
  if (!b) return a;
  if (a.rank > b.rank) {
    settle(a);
    a.right = join(a.right, b);
    return a;
  }
  settle(b);
  b.left = join(a, b.left);
  return b;
}

function edge(node: Node, side: "left" | "right"): Node {
  settle(node);
  const next = node[side];
  return next ? edge(next, side) : node;
}

function walk(node: Node | null, out: [number, number][]) {
  if (!node) return;
  settle(node);
  walk(node.left, out);
  out.push([node.from, node.to]);
  walk(node.right, out);
}
