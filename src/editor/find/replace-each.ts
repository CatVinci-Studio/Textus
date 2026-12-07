import {
  Fragment,
  ReplaceError,
  Slice,
  type Mark,
  type Node as ProseNode,
  type ResolvedPos,
  type Schema,
} from "@milkdown/kit/prose/model";
import {
  Selection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import {
  Step,
  StepMap,
  StepResult,
  type Mappable,
} from "@milkdown/kit/prose/transform";
import {
  PackedReplacements,
  type PackedJSON,
  type Replacement,
} from "./packed-replacements";
import { MOST_RANGES, SortedStepMap } from "./sorted-step-map";

/**
 * Many replacements as one step, each inside a top-level block. As steps of
 * their own, ProseMirror keeps a whole document per step for the
 * transaction (and history keeps a step and a map each): a Replace All of
 * 35,000 matches held well over a gigabyte at once. Here each block is
 * built once and the document once; its map still moves every position
 * exactly as the separate steps would. The replacements are kept packed
 * (packed-replacements.ts): the history keeps this step's inverse.
 */
export class ReplaceEachStep extends Step {
  readonly replacements: PackedReplacements;

  /** In document order, none overlapping. */
  constructor(replacements: readonly Replacement[] | PackedReplacements) {
    super();
    this.replacements =
      replacements instanceof PackedReplacements
        ? replacements
        : PackedReplacements.of(replacements);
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
      const r = this.replacements;
      const ranges = new Int32Array(r.count * 3);
      for (let i = 0; i < r.count; i++) {
        ranges[i * 3] = r.from(i);
        ranges[i * 3 + 1] = r.to(i) - r.from(i);
        ranges[i * 3 + 2] = r.size(i);
      }
      this.stepMap = new SortedStepMap(ranges);
    }
    return this.stepMap;
  }

  invert(doc: ProseNode): Step {
    return new ReplaceEachStep(this.replacements.inverted(doc));
  }

  /** As ReplaceStep maps itself, each replacement apart; one whose range
   *  was deleted is dropped. */
  map(mapping: Mappable): Step | null {
    const mapped = this.replacements.moved((a, b) => {
      const from = mapping.mapResult(a, 1);
      const to = mapping.mapResult(b, -1);
      if (from.deletedAcross && to.deletedAcross) return null;
      return [from.pos, Math.max(from.pos, to.pos)];
    });
    return mapped.count ? new ReplaceEachStep(mapped) : null;
  }

  /** Roughly the bytes it keeps, with its map once made. */
  get weight(): number {
    const map = this.stepMap as SortedStepMap | null;
    return this.replacements.weight + (map?.weight ?? 0);
  }

  toJSON() {
    return { stepType: "replaceEach", ...this.replacements.toJSON() };
  }

  static fromJSON(
    schema: Schema,
    json: PackedJSON | { replacements: OldJSON[] },
  ) {
    if ("at" in json)
      return new ReplaceEachStep(PackedReplacements.fromJSON(schema, json));
    // As undo files before 1.4.10 wrote it: one slice each.
    return new ReplaceEachStep(
      json.replacements.map((r) => ({
        from: r.from,
        to: r.to,
        slice: Slice.fromJSON(schema, r.slice),
      })),
    );
  }
}

interface OldJSON {
  from: number;
  to: number;
  slice: unknown;
}

Step.jsonID("replaceEach", ReplaceEachStep);

/** `doc` with the replacements made: each top-level block they reach
 *  rebuilt once, from its last replacement to its first, and the document
 *  copied once. */
function replaceEach(doc: ProseNode, replacements: PackedReplacements) {
  const { schema } = doc.type;
  const count = replacements.count;
  const blocks: ProseNode[] = [];
  doc.content.forEach((block) => blocks.push(block));
  let index = 0;
  let start = 0;
  let r = 0;
  while (r < count) {
    const from = replacements.from(r);
    // Measured on the blocks as they were: those built are another size.
    while (index < blocks.length && start + doc.child(index).nodeSize <= from)
      start += doc.child(index++).nodeSize;
    const block = blocks[index];
    // Inside this block, its content's own positions.
    const end = start + (block?.nodeSize ?? 0);
    let last = r;
    while (last + 1 < count && replacements.from(last + 1) < end) last++;
    if (!block || from <= start || replacements.to(last) >= end)
      throw new ReplaceError("A replacement reaches outside its block");
    let built = block;
    for (let k = last; k >= r; k--)
      built = built.replace(
        replacements.from(k) - start - 1,
        replacements.to(k) - start - 1,
        replacements.slice(k, schema),
      );
    blocks[index] = built;
    r = last + 1;
  }
  return doc.copy(Fragment.fromArray(blocks));
}

/** `tr.insertText(text, from, to)`, its newlines as withLineBreaks puts
 *  them. */
export function insertReplacement(
  tr: Transaction,
  from: number,
  to: number,
  text: string,
): Transaction {
  const $from = tr.doc.resolve(from);
  const marks =
    (to === from ? $from.marks() : $from.marksAcross(tr.doc.resolve(to))) ?? [];
  const put = withLineBreaks($from, text, marks);
  if (typeof put === "string") return tr.insertText(put, from, to);
  tr.replace(from, to, put);
  if (!tr.selection.empty) tr.setSelection(Selection.near(tr.selection.$to));
  return tr;
}

/** `text` as it goes in at `$from`: in a code block, newlines and all;
 *  elsewhere each newline a line break as Shift+Enter makes, since one left
 *  in a paragraph's text shows as a break but saves as a newline Markdown
 *  reads back as a space. A heading has no line break: a space there. */
function withLineBreaks(
  $from: ResolvedPos,
  text: string,
  marks: readonly Mark[],
): string | Slice {
  if (!text.includes("\n")) return text;
  let depth = $from.depth;
  while (depth > 0 && !$from.node(depth).isTextblock) depth--;
  const block = $from.node(depth);
  if (block.type.spec.code) return text;
  const { schema } = block.type;
  const hardbreak = schema.nodes.hardbreak;
  const index = $from.index();
  if (
    !hardbreak ||
    block.type.name === "heading" ||
    !$from.parent.canReplaceWith(index, index, hardbreak)
  )
    return text.replace(/\n/g, " ");
  const nodes: ProseNode[] = [];
  text.split("\n").forEach((line, i) => {
    if (i) nodes.push(hardbreak.create());
    if (line) nodes.push(schema.text(line, marks));
  });
  return new Slice(Fragment.from(nodes), 0, 0);
}

/**
 * `edits` made as `tr.insertText(text, from, to)` would make each, as one
 * ReplaceEachStep: the text takes the marks of what it replaces, its
 * newlines put as withLineBreaks says. Null when
 * one isn't a plain replacement inside a textblock (emptying a whole
 * textblock removes it); those go step by step.
 */
export function replaceEachTr(
  state: EditorState,
  edits: readonly { from: number; to: number; text: string }[],
): Transaction | null {
  const { doc } = state;
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  // In runs of at most MOST_RANGES, each its own step.
  const runs: PackedReplacements[] = [];
  let run = PackedReplacements.builder();
  let inRun = 0;
  let end = 0;
  for (const { from, to, text } of sorted) {
    if (from < end) return null;
    end = to;
    const $from = doc.resolve(from);
    const $to = doc.resolve(to);
    if (!$from.parent.inlineContent || !$from.sameParent($to)) return null;
    if (!text && from === $from.start() && to === $to.end()) return null;
    const marks = (to === from ? $from.marks() : $from.marksAcross($to)) ?? [];
    const put = withLineBreaks($from, text, marks);
    if (typeof put === "string") run.text(from, to, put, marks);
    else run.slice(from, to, put);
    if (++inRun === MOST_RANGES) {
      runs.push(run.done());
      run = PackedReplacements.builder();
      inRun = 0;
    }
  }
  if (inRun) runs.push(run.done());
  const tr = state.tr;
  // The last ones first: each step leaves the places of those before it.
  for (let i = runs.length - 1; i >= 0; i--)
    tr.step(new ReplaceEachStep(runs[i]));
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
