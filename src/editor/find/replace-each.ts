import {
  Fragment,
  ReplaceError,
  Slice,
  type Node as ProseNode,
  type Schema,
} from "@milkdown/kit/prose/model";
import {
  Selection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import {
  MapResult,
  Step,
  StepMap,
  StepResult,
  type Mappable,
} from "@milkdown/kit/prose/transform";

/** One replacement: [from, to) of the document before, and what goes there. */
export interface Replacement {
  from: number;
  to: number;
  slice: Slice;
}

/**
 * Many replacements as one step, each inside a top-level block. As steps of
 * their own, ProseMirror keeps a whole document per step for the
 * transaction (and history keeps a step and a map each): a Replace All of
 * 35,000 matches held well over a gigabyte at once. Here each block is
 * built once and the document once; its map still moves every position
 * exactly as the separate steps would.
 */
export class ReplaceEachStep extends Step {
  /** In document order, none overlapping. */
  constructor(readonly replacements: readonly Replacement[]) {
    super();
  }

  apply(doc: ProseNode): StepResult {
    try {
      return StepResult.ok(replaceEach(doc, this.replacements));
    } catch (e) {
      if (e instanceof ReplaceError) return StepResult.fail(e.message);
      throw e;
    }
  }

  private stepMap: StepMap | null = null;

  getMap(): StepMap {
    if (!this.stepMap) {
      const ranges: number[] = [];
      for (const r of this.replacements)
        ranges.push(r.from, r.to - r.from, r.slice.size);
      this.stepMap = new SortedStepMap(ranges);
    }
    return this.stepMap;
  }

  invert(doc: ProseNode): Step {
    let shift = 0;
    return new ReplaceEachStep(
      this.replacements.map((r) => {
        const from = r.from + shift;
        shift += r.slice.size - (r.to - r.from);
        return {
          from,
          to: from + r.slice.size,
          slice: doc.slice(r.from, r.to),
        };
      }),
    );
  }

  /** As ReplaceStep maps itself, each replacement apart; one whose range
   *  was deleted is dropped. */
  map(mapping: Mappable): Step | null {
    const mapped: Replacement[] = [];
    for (const r of this.replacements) {
      const from = mapping.mapResult(r.from, 1);
      const to = mapping.mapResult(r.to, -1);
      if (from.deletedAcross && to.deletedAcross) continue;
      mapped.push({
        from: from.pos,
        to: Math.max(from.pos, to.pos),
        slice: r.slice,
      });
    }
    return mapped.length ? new ReplaceEachStep(mapped) : null;
  }

  toJSON() {
    return {
      stepType: "replaceEach",
      replacements: this.replacements.map((r) => ({
        from: r.from,
        to: r.to,
        slice: r.slice.toJSON(),
      })),
    };
  }

  static fromJSON(schema: Schema, json: { replacements: unknown }) {
    const list = json.replacements as {
      from: number;
      to: number;
      slice: unknown;
    }[];
    return new ReplaceEachStep(
      list.map((r) => ({
        from: r.from,
        to: r.to,
        slice: Slice.fromJSON(schema, r.slice),
      })),
    );
  }
}

Step.jsonID("replaceEach", ReplaceEachStep);

/** The most ranges one map tells apart: ProseMirror keeps a range's index
 *  in 16 bits of what it recovers a position by. */
const MOST_RANGES = 0xffff;

/**
 * A StepMap of sorted ranges that finds a position's range by binary
 * search: StepMap walks its ranges from the first, so mapping each of a
 * document's decorations through 35,000 of them cost half a second.
 * Inverted, it is a plain StepMap.
 */
class SortedStepMap extends StepMap {
  /** Each range's old end, and what the ranges before it add. */
  private readonly ends: Float64Array;
  private readonly before: Float64Array;

  constructor(private readonly list: readonly number[]) {
    super(list);
    const n = list.length / 3;
    this.ends = new Float64Array(n);
    this.before = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      this.ends[i] = list[i * 3] + list[i * 3 + 1];
      this.before[i + 1] = this.before[i] + list[i * 3 + 2] - list[i * 3 + 1];
    }
  }

  map(pos: number, assoc = 1): number {
    return this.find(pos, assoc, true) as number;
  }

  mapResult(pos: number, assoc = 1): MapResult {
    return this.find(pos, assoc, false) as MapResult;
  }

  /** StepMap's own mapping, from the first range ending at or after
   *  `pos`: every range before it ends before `pos` and only shifts it. */
  private find(pos: number, assoc: number, simple: boolean) {
    const { ends, list } = this;
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    const diff = this.before[lo];
    const start = list[lo * 3];
    if (lo === ends.length || start > pos)
      return simple ? pos + diff : new Result(pos + diff, 0, null);
    const oldSize = list[lo * 3 + 1];
    const newSize = list[lo * 3 + 2];
    const end = start + oldSize;
    const side = !oldSize
      ? assoc
      : pos === start
        ? -1
        : pos === end
          ? 1
          : assoc;
    const result = start + diff + (side < 0 ? 0 : newSize);
    if (simple) return result;
    const recover =
      pos === (assoc < 0 ? start : end) ? null : lo + (pos - start) * 0x10000;
    let del = 0;
    if (oldSize) {
      del |= pos === start ? DEL_AFTER : pos === end ? DEL_BEFORE : DEL_ACROSS;
      if (assoc < 0 ? pos !== start : pos !== end) del |= DEL_SIDE;
    }
    // A replacement right after this one deletes the side after too, as
    // the two mapped one after the other say.
    const next = (lo + 1) * 3;
    if (pos === end && list[next] === pos && list[next + 1]) {
      del |= DEL_AFTER;
      if (assoc > 0) del |= DEL_SIDE;
    }
    return new Result(result, del, recover);
  }
}

// MapResult's deletion flags and constructor, as StepMap makes them.
const DEL_BEFORE = 1;
const DEL_AFTER = 2;
const DEL_ACROSS = 4;
const DEL_SIDE = 8;
const Result = MapResult as unknown as new (
  pos: number,
  delInfo: number,
  recover: number | null,
) => MapResult;

/** `doc` with the replacements made: each top-level block they reach
 *  rebuilt once, from its last replacement to its first, and the document
 *  copied once. */
function replaceEach(doc: ProseNode, replacements: readonly Replacement[]) {
  const blocks: ProseNode[] = [];
  doc.content.forEach((block) => blocks.push(block));
  let index = 0;
  let start = 0;
  let r = 0;
  while (r < replacements.length) {
    const { from } = replacements[r];
    // Measured on the blocks as they were: those built are another size.
    while (index < blocks.length && start + doc.child(index).nodeSize <= from)
      start += doc.child(index++).nodeSize;
    const block = blocks[index];
    // Inside this block, its content's own positions.
    const end = start + (block?.nodeSize ?? 0);
    let last = r;
    while (last + 1 < replacements.length && replacements[last + 1].from < end)
      last++;
    if (!block || from <= start || replacements[last].to >= end)
      throw new ReplaceError("A replacement reaches outside its block");
    let built = block;
    for (let k = last; k >= r; k--) {
      const { from: f, to, slice } = replacements[k];
      built = built.replace(f - start - 1, to - start - 1, slice);
    }
    blocks[index] = built;
    r = last + 1;
  }
  return doc.copy(Fragment.fromArray(blocks));
}

/**
 * `edits` made as `tr.insertText(text, from, to)` would make each, as one
 * ReplaceEachStep: the text takes the marks of what it replaces. Null when
 * one isn't a plain replacement inside a textblock (emptying a whole
 * textblock removes it); those go step by step.
 */
export function replaceEachTr(
  state: EditorState,
  edits: readonly { from: number; to: number; text: string }[],
): Transaction | null {
  const { doc, schema } = state;
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  const replacements: Replacement[] = [];
  let end = 0;
  for (const { from, to, text } of sorted) {
    if (from < end) return null;
    end = to;
    const $from = doc.resolve(from);
    const $to = doc.resolve(to);
    if (!$from.parent.inlineContent || !$from.sameParent($to)) return null;
    if (!text && from === $from.start() && to === $to.end()) return null;
    const marks = to === from ? $from.marks() : $from.marksAcross($to);
    const slice = text
      ? new Slice(Fragment.from(schema.text(text, marks)), 0, 0)
      : Slice.empty;
    replacements.push({ from, to, slice });
  }
  const tr = state.tr;
  // The last ones first: each step leaves the places of those before it.
  const last = Math.floor((replacements.length - 1) / MOST_RANGES);
  for (let i = last * MOST_RANGES; i >= 0; i -= MOST_RANGES)
    tr.step(new ReplaceEachStep(replacements.slice(i, i + MOST_RANGES)));
  const caret = collapsedAt(state, sorted);
  if (caret !== null) tr.setSelection(Selection.near(tr.doc.resolve(caret)));
  return tr;
}

/** Where insertText, replacing each edit from the last, leaves a selection
 *  it collapses: one ending where a replacement's text ends, at that end
 *  (in the final document); null when it leaves it as mapped. */
function collapsedAt(
  state: EditorState,
  sorted: readonly { from: number; to: number; text: string }[],
): number | null {
  if (state.selection.empty) return null;
  let to = state.selection.to;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const { from, to: end, text } = sorted[i];
    to = new StepMap([from, end - from, text.length]).map(to);
    if (!text || to !== from + text.length) continue;
    // The edits before this one move it by what they add.
    for (let k = 0; k < i; k++)
      to += sorted[k].text.length - (sorted[k].to - sorted[k].from);
    return to;
  }
  return null;
}
