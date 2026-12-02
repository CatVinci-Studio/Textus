import { MapResult, StepMap } from "@milkdown/kit/prose/transform";

/** The most ranges one map tells apart: ProseMirror keeps a range's index
 *  in 16 bits of what it recovers a position by. */
export const MOST_RANGES = 0xffff;

/**
 * A StepMap of sorted ranges that finds a position's range by binary
 * search: StepMap walks its ranges from the first, so mapping each of a
 * document's decorations through 35,000 of them cost half a second.
 * Inverted, it is a plain StepMap. Its ranges are 32-bit integers (a
 * history keeps one map per Replace All): 20 bytes a range in all.
 */
export class SortedStepMap extends StepMap {
  /** Each range's old end, and what the ranges before it add. */
  private readonly ends: Int32Array;
  private readonly before: Int32Array;
  private readonly list: Int32Array;

  constructor(list: Int32Array) {
    // cast: StepMap only indexes its ranges; an Int32Array reads the same.
    super(list as unknown as number[]);
    this.list = list;
    const n = list.length / 3;
    this.ends = new Int32Array(n);
    this.before = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      this.ends[i] = list[i * 3] + list[i * 3 + 1];
      this.before[i + 1] = this.before[i] + list[i * 3 + 2] - list[i * 3 + 1];
    }
  }

  /** Roughly the bytes it keeps. */
  get weight(): number {
    return this.list.byteLength + this.ends.byteLength + this.before.byteLength;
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
// cast: prosemirror-transform doesn't export MapResult's constructor type.
const Result = MapResult as unknown as new (
  pos: number,
  delInfo: number,
  recover: number | null,
) => MapResult;
