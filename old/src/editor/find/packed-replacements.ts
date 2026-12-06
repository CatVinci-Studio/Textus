import {
  Fragment,
  Slice,
  type Mark,
  type Node as ProseNode,
  type Schema,
} from "@milkdown/kit/prose/model";

/** One replacement: [from, to) of the document before, and what goes there. */
export interface Replacement {
  from: number;
  to: number;
  slice: Slice;
}

/**
 * Replace All's replacements as the history keeps them. Nearly every one
 * is plain text in one set of marks, so each is two positions, where its
 * text ends in one shared string and which mark set it has: about 16 bytes
 * and its characters, where a Slice, Fragment and text node each came to
 * some 300 bytes a match - most of what a large document's undo history
 * held. A replacement that isn't plain text keeps its Slice.
 */
export class PackedReplacements {
  /** Made by `of` and `builder()`, not by hand. */
  constructor(
    /** From and to of each, in document order. */
    private readonly at: Int32Array,
    /** Where each one's text ends in `text`. */
    private readonly ends: Int32Array,
    private readonly text: string,
    /** Each one's mark set, an index into `markSets`. */
    private readonly markOf: Uint16Array | Int32Array,
    private readonly markSets: readonly (readonly Mark[])[],
    /** Those that aren't plain text, by index. */
    private readonly slices: ReadonlyMap<number, Slice>,
  ) {}

  get count(): number {
    return this.ends.length;
  }

  from(i: number): number {
    return this.at[i * 2];
  }

  to(i: number): number {
    return this.at[i * 2 + 1];
  }

  /** The size the `i`th puts in (its slice's size). */
  size(i: number): number {
    const slice = this.slices.get(i);
    return slice ? slice.size : this.ends[i] - (i ? this.ends[i - 1] : 0);
  }

  /** The `i`th's slice, made now in `schema` for plain text. */
  slice(i: number, schema: Schema): Slice {
    const kept = this.slices.get(i);
    if (kept) return kept;
    const text = this.text.slice(i ? this.ends[i - 1] : 0, this.ends[i]);
    if (!text) return Slice.empty;
    return new Slice(
      Fragment.from(schema.text(text, this.markSets[this.markOf[i]])),
      0,
      0,
    );
  }

  /** Roughly the bytes it keeps. */
  get weight(): number {
    let weight =
      this.at.byteLength +
      this.ends.byteLength +
      this.markOf.byteLength +
      this.text.length * 2 +
      this.markSets.length * 64;
    for (const slice of this.slices.values()) weight += 128 + slice.size * 2;
    return weight;
  }

  /** The same replacements at other places, those `place` drops left out. */
  moved(
    place: (from: number, to: number) => [number, number] | null,
  ): PackedReplacements {
    const into = new Packer(this.markSets);
    for (let i = 0; i < this.count; i++) {
      const at = place(this.from(i), this.to(i));
      if (!at) continue;
      const slice = this.slices.get(i);
      if (slice) into.slice(at[0], at[1], slice);
      else
        into.text(
          at[0],
          at[1],
          this.text.slice(i ? this.ends[i - 1] : 0, this.ends[i]),
          this.markSets[this.markOf[i]],
        );
    }
    return into.done();
  }

  /** What puts them back, in the document after them: each one's range
   *  there and what it replaced in `doc`. */
  inverted(doc: ProseNode): PackedReplacements {
    const into = new Packer(this.markSets);
    let shift = 0;
    for (let i = 0; i < this.count; i++) {
      const from = this.from(i);
      const to = this.to(i);
      const start = from + shift;
      const size = this.size(i);
      shift += size - (to - from);
      const run = textRun(doc, from, to);
      if (run) into.text(start, start + size, run.text, run.marks);
      else into.slice(start, start + size, doc.slice(from, to));
    }
    return into.done();
  }

  toJSON() {
    return {
      at: Array.from(this.at),
      ends: Array.from(this.ends),
      text: this.text,
      markOf: Array.from(this.markOf),
      markSets: this.markSets.map((set) => set.map((mark) => mark.toJSON())),
      slices: [...this.slices].map(([i, slice]) => [i, slice.toJSON()]),
    };
  }

  static fromJSON(schema: Schema, json: PackedJSON): PackedReplacements {
    const markSets = json.markSets.map((set) =>
      set.map((mark) => schema.markFromJSON(mark)),
    );
    return new PackedReplacements(
      Int32Array.from(json.at),
      Int32Array.from(json.ends),
      json.text,
      markIndex(json.markOf, markSets.length),
      markSets,
      new Map(
        json.slices.map(([i, slice]) => [i, Slice.fromJSON(schema, slice)]),
      ),
    );
  }

  static of(replacements: readonly Replacement[]): PackedReplacements {
    const into = new Packer([]);
    for (const { from, to, slice } of replacements) {
      const only = slice.content.childCount === 1 && slice.content.firstChild;
      if (slice.size === 0) into.text(from, to, "", []);
      else if (only && only.isText && !slice.openStart && !slice.openEnd)
        into.text(from, to, only.text!, only.marks);
      else into.slice(from, to, slice);
    }
    return into.done();
  }

  /** Built one by one, in document order. */
  static builder(): Packer {
    return new Packer([]);
  }
}

export interface PackedJSON {
  at: number[];
  ends: number[];
  text: string;
  markOf: number[];
  markSets: unknown[][];
  slices: [number, unknown][];
}

/** The text [from, to) of `doc` when it is one run of one text node: its
 *  text and marks. Null otherwise. */
function textRun(
  doc: ProseNode,
  from: number,
  to: number,
): { text: string; marks: readonly Mark[] } | null {
  if (from === to) return { text: "", marks: [] };
  const $from = doc.resolve(from);
  const parent = $from.parent;
  if (!parent.inlineContent) return null;
  const { node, offset } = parent.childAfter($from.parentOffset);
  if (!node?.isText) return null;
  const start = $from.start() + offset;
  if (to > start + node.nodeSize) return null;
  return {
    text: node.text!.slice(from - start, to - start),
    marks: node.marks,
  };
}

/** Builds PackedReplacements: each mark set kept once. */
class Packer {
  private readonly at: number[] = [];
  private readonly ends: number[] = [];
  private readonly parts: string[] = [];
  private readonly markOf: number[] = [];
  private readonly markSets: (readonly Mark[])[];
  private readonly slices = new Map<number, Slice>();
  private length = 0;

  constructor(markSets: readonly (readonly Mark[])[]) {
    this.markSets = [...markSets];
  }

  private setOf(marks: readonly Mark[]): number {
    // Few sets in a Replace All: most often none, or the last one met.
    for (let k = this.markSets.length - 1; k >= 0; k--) {
      const set = this.markSets[k];
      if (set === marks || sameSet(set, marks)) return k;
    }
    this.markSets.push(marks);
    return this.markSets.length - 1;
  }

  text(from: number, to: number, text: string, marks: readonly Mark[]): void {
    this.at.push(from, to);
    this.parts.push(text);
    this.length += text.length;
    this.ends.push(this.length);
    this.markOf.push(text ? this.setOf(marks) : 0);
  }

  slice(from: number, to: number, slice: Slice): void {
    this.slices.set(this.ends.length, slice);
    this.at.push(from, to);
    this.ends.push(this.length);
    this.markOf.push(0);
  }

  done(): PackedReplacements {
    return new PackedReplacements(
      Int32Array.from(this.at),
      Int32Array.from(this.ends),
      // Joined: a flat string of its own, holding no paragraph's text.
      this.parts.join(""),
      markIndex(this.markOf, this.markSets.length),
      this.markSets,
      this.slices,
    );
  }
}

/** Mark set indexes, two bytes each while they fit. */
const markIndex = (list: number[], sets: number) =>
  sets <= 0x10000 ? Uint16Array.from(list) : Int32Array.from(list);

function sameSet(a: readonly Mark[], b: readonly Mark[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!a[i].eq(b[i])) return false;
  return true;
}
