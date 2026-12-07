import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

/**
 * Two of ProseMirror's lookups made logarithmic, with the same
 * answers. Both were linear in the document's top-level blocks and run once
 * per block or per decoration, so a keystroke in a document of millions of
 * characters cost seconds:
 *
 * - `Fragment.findIndex` walked the children from the start. Node
 *   decorations are checked with it every time a decoration set is mapped,
 *   so mapping thousands of them over a long document was quadratic.
 * - `DecorationSet.forChild` scanned every top-level decoration for each
 *   child the view redraws, though only inline ones pass to a child, and
 *   found the child's own set by a linear walk.
 * - `DecorationSet.create` scanned every decoration for each child to find
 *   those inside it: the find bar's 35,000 highlights over 5,000 blocks
 *   cost 165 ms a keystroke of its query.
 *
 * Measured by `npm run bench:large-doc`. Installed once, from
 * editor-extensions.ts.
 */

/** Below this many children the original walk is as fast. */
const SMALL = 64;

type IndexFound = { index: number; offset: number };

/** Each fragment's children's end positions, built on first use; fragments
 *  never change. */
const ends = new WeakMap<Fragment, Int32Array>();

function endsOf(fragment: Fragment): Int32Array {
  let list = ends.get(fragment);
  if (!list) {
    list = new Int32Array(fragment.childCount);
    let pos = 0;
    for (let i = 0; i < fragment.childCount; i++) {
      pos += fragment.child(i).nodeSize;
      list[i] = pos;
    }
    ends.set(fragment, list);
  }
  return list;
}

/** Fragment.findIndex by binary search over the children's ends. */
export function fastFindIndex(
  fragment: Fragment,
  pos: number,
  original: (pos: number) => IndexFound,
): IndexFound {
  if (fragment.childCount < SMALL || pos <= 0 || pos >= fragment.size)
    return original.call(fragment, pos);
  const list = endsOf(fragment);
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] >= pos) hi = mid;
    else lo = mid + 1;
  }
  const end = list[lo];
  if (end === pos) return { index: lo + 1, offset: end };
  return { index: lo, offset: lo === 0 ? 0 : list[lo - 1] };
}

type SetInternals = DecorationSet & {
  local: { inline: boolean }[];
  children: (number | DecorationSet)[];
};

/** Whether each set holds an inline decoration at its own level. */
const hasInline = new WeakMap<DecorationSet, boolean>();

/** DecorationSet.forChild: the child's own set found by binary search, and
 *  the walk over top-level decorations skipped when none is inline (node
 *  and widget decorations never pass to a child). */
export function fastForChild(
  set: DecorationSet,
  offset: number,
  node: ProseNode,
  original: (offset: number, node: ProseNode) => DecorationSet,
): DecorationSet {
  const inner = set as SetInternals;
  if (set === DecorationSet.empty || node.isLeaf || !inner.children)
    return original.call(set, offset, node);
  let inline = hasInline.get(set);
  if (inline === undefined) {
    inline = inner.local.some((deco) => deco.inline);
    hasInline.set(set, inline);
  }
  if (inline) return original.call(set, offset, node);
  const children = inner.children;
  let lo = 0;
  let hi = children.length / 3;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((children[mid * 3] as number) < offset) lo = mid + 1;
    else hi = mid;
  }
  const at = lo * 3;
  return at < children.length && children[at] === offset
    ? (children[at + 2] as DecorationSet)
    : DecorationSet.empty;
}

type DecorationInternals = Decoration & {
  type: { valid: (node: ProseNode, span: Decoration) => boolean };
};
// cast: DecorationSet's constructor is private.
const makeSet = DecorationSet as unknown as new (
  local: Decoration[],
  children: (number | DecorationSet)[],
) => DecorationSet;
// cast: Decoration's constructor is private.
const makeDecoration = Decoration as unknown as new (
  from: number,
  to: number,
  type: unknown,
) => Decoration;

/** ProseMirror's buildTree, each decoration put into the child holding it
 *  by binary search: the same tree, the same order within it. */
function buildTree(
  spans: readonly Decoration[],
  node: ProseNode,
  offset: number,
): DecorationSet {
  const count = node.childCount;
  const starts = new Array<number>(count);
  for (let i = 0, pos = offset; i < count; i++) {
    starts[i] = pos;
    pos += node.child(i).nodeSize;
  }
  const inside = new Array<Decoration[] | undefined>(count);
  const rest: Decoration[] = [];
  for (const span of spans) {
    // Only the last child starting before it can hold it strictly inside.
    let lo = 0;
    let hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] < span.from) lo = mid + 1;
      else hi = mid;
    }
    const at = lo - 1;
    const child = at >= 0 ? node.child(at) : null;
    if (child && !child.isLeaf && span.to < starts[at] + child.nodeSize)
      (inside[at] ??= []).push(span);
    else rest.push(span);
  }
  const children: (number | DecorationSet)[] = [];
  for (let i = 0; i < count; i++) {
    const found = inside[i];
    if (!found) continue;
    const child = node.child(i);
    const subtree = buildTree(found, child, starts[i] + 1);
    if (subtree !== DecorationSet.empty)
      children.push(
        starts[i] - offset,
        starts[i] - offset + child.nodeSize,
        subtree,
      );
  }
  const locals = (
    offset
      ? rest.map(
          (span) =>
            new makeDecoration(
              span.from - offset,
              span.to - offset,
              (span as DecorationInternals).type,
            ),
        )
      : rest
  )
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .filter((span) => (span as DecorationInternals).type.valid(node, span));
  return locals.length || children.length
    ? new makeSet(locals, children)
    : DecorationSet.empty;
}

/** DecorationSet.create with buildTree's search for each child's
 *  decorations made logarithmic. */
export function fastCreate(
  doc: ProseNode,
  decorations: readonly Decoration[],
  original: (doc: ProseNode, decorations: Decoration[]) => DecorationSet,
): DecorationSet {
  if (doc.childCount < SMALL)
    return original.call(DecorationSet, doc, decorations as Decoration[]);
  return decorations.length
    ? buildTree(decorations, doc, 0)
    : DecorationSet.empty;
}

let installed = false;

export function installProseMirrorSpeedups() {
  if (installed) return;
  installed = true;
  // cast: findIndex is internal to prosemirror-model.
  const fragment = Fragment.prototype as unknown as {
    findIndex: (pos: number) => IndexFound;
  };
  const findIndex = fragment.findIndex;
  fragment.findIndex = function (this: Fragment, pos: number) {
    return fastFindIndex(this, pos, findIndex);
  };
  // cast: forChild is internal to prosemirror-view.
  const decorations = DecorationSet.prototype as unknown as {
    forChild: (offset: number, node: ProseNode) => DecorationSet;
  };
  const forChild = decorations.forChild;
  decorations.forChild = function (
    this: DecorationSet,
    offset: number,
    node: ProseNode,
  ) {
    return fastForChild(this, offset, node, forChild);
  };
  // cast: replaces a static the types mark read-only.
  const sets = DecorationSet as unknown as {
    create: (doc: ProseNode, decorations: Decoration[]) => DecorationSet;
  };
  const create = sets.create;
  sets.create = (doc: ProseNode, decorations: Decoration[]) =>
    fastCreate(doc, decorations, create);
}
