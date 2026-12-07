import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { Mapping } from "@milkdown/kit/prose/transform";
import {
  Decoration,
  DecorationSet,
  type EditorView,
} from "@milkdown/kit/prose/view";

/**
 * Layers: marks others put over the text, which the editor draws. A layer's
 * owner (a find, a revision, a note, what an extension marks) says where
 * each mark is and what it is; it holds no drawing of its own. The owner
 * keeps its marks in its own state and names them to the editor with
 * `drawsLayer`.
 */

/** What a mark may carry for its owner to read back (`LayerMark.spec`). */
type MarkSpec = Record<string, unknown>;

/** How a widget takes its place among what else stands at its position. */
export interface WidgetSpec extends MarkSpec {
  /** Under 0: before the caret and the text at its place; else after. */
  side?: number;
  /** Two widgets with the same key are the same one: it isn't drawn again. */
  key?: string;
  /** True: the editor never sees this event from inside the widget. */
  stopEvent?: (event: Event) => boolean;
  /** Whether a selection change inside it is the widget's own. */
  ignoreSelection?: boolean;
  destroy?: (node: Node) => void;
}

/** One mark of a layer: on text, on a whole block, or an element standing
 *  at a place. Made with `textMark`, `blockMark` and `widgetMark`. */
export class LayerMark {
  /** @internal */
  constructor(readonly drawn: Decoration) {}
  get from(): number {
    return this.drawn.from;
  }
  get to(): number {
    return this.drawn.to;
  }
  /** What its owner gave with it, as it gave it. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the owner's own shape, as ProseMirror keeps it
  get spec(): any {
    return this.drawn.spec;
  }
}

/** A mark on the text from `from` to `to`: the attributes its spans get. */
export function textMark(
  from: number,
  to: number,
  attrs: Record<string, string>,
  spec?: MarkSpec,
): LayerMark {
  return new LayerMark(Decoration.inline(from, to, attrs, spec));
}

/** A mark on the whole block from `from` to `to`: attributes of its element. */
export function blockMark(
  from: number,
  to: number,
  attrs: Record<string, string>,
  spec?: MarkSpec,
): LayerMark {
  return new LayerMark(Decoration.node(from, to, attrs, spec));
}

/** An element standing at `at`, drawn when it comes into the document. */
export function widgetMark(
  at: number,
  draw: ((view: EditorView, getPos: () => number | undefined) => Node) | Node,
  spec?: WidgetSpec,
): LayerMark {
  return new LayerMark(Decoration.widget(at, draw, spec));
}

/** A layer's marks in a document: they follow its changes with `map`. */
export class Marks {
  static readonly empty = new Marks(DecorationSet.empty);

  /** @internal */
  constructor(readonly drawn: DecorationSet) {}

  static of(doc: ProseNode, marks: readonly LayerMark[]): Marks {
    if (marks.length === 0) return Marks.empty;
    return new Marks(
      DecorationSet.create(
        doc,
        marks.map((mark) => mark.drawn),
      ),
    );
  }

  /** The marks where a change left them; one whose text went is dropped. */
  map(mapping: Mapping, doc: ProseNode): Marks {
    if (this === Marks.empty) return this;
    const next = this.drawn.map(mapping, doc);
    return next === this.drawn ? this : wrap(next);
  }

  /** The marks touching `from`..`to` (all, without them) whose spec
   *  passes `keep`. */
  find(
    from?: number,
    to?: number,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the owner's own shape
    keep?: (spec: any) => boolean,
  ): LayerMark[] {
    return this.drawn.find(from, to, keep).map((drawn) => new LayerMark(drawn));
  }

  add(doc: ProseNode, marks: readonly LayerMark[]): Marks {
    if (marks.length === 0) return this;
    return wrap(
      this.drawn.add(
        doc,
        marks.map((mark) => mark.drawn),
      ),
    );
  }

  remove(marks: readonly LayerMark[]): Marks {
    if (marks.length === 0) return this;
    return wrap(this.drawn.remove(marks.map((mark) => mark.drawn)));
  }
}

function wrap(set: DecorationSet): Marks {
  return set === DecorationSet.empty ? Marks.empty : new Marks(set);
}

/** The layers some editor draws, by name: one owner each. */
const names = new Set<string>();

export function layerNames(): string[] {
  return [...names];
}

/**
 * The props that have the editor draw layer `name`: `read` gives the
 * layer's marks in a state (none: nothing drawn). Spread into the plugin
 * that keeps the marks; a layer drawn later lies over an earlier one.
 */
export function drawsLayer(
  name: string,
  read: (state: EditorState) => Marks | null | undefined,
): { decorations: (state: EditorState) => DecorationSet | undefined } {
  names.add(name);
  return { decorations: (state) => read(state)?.drawn };
}
