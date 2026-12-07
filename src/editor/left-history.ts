import { history } from "@milkdown/kit/prose/history";
import { type Node as ProseNode, Schema } from "@milkdown/kit/prose/model";
import {
  EditorState,
  type Plugin,
  TextSelection,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { Step, StepMap } from "@milkdown/kit/prose/transform";
// Replace All's step, registered for Step.fromJSON below.
import "./find/replace-each";

// An editor's undo and redo history taken out as plain data when the editor
// goes, and given to the next editor of the same document as its starting
// state: no step is applied again, so nothing else in the editor sees an
// edit. The shapes are prosemirror-history's own (1.5).

export interface Item {
  map: StepMap;
  step?: Step;
  selection?: unknown;
  mirrorOffset?: number;
}
interface Rope<T> {
  readonly length: number;
  forEach(f: (item: T, i: number) => unknown): void;
  append(items: T[]): Rope<T>;
  slice(from: number, to?: number): Rope<T>;
}
export interface Branch<T> {
  items: Rope<T>;
  eventCount: number;
}
export interface HistoryState {
  done: Branch<Item>;
  undone: Branch<Item>;
  prevRanges: readonly number[] | null;
  prevTime: number;
  prevComposition: number;
}
type Class<T> = new (...args: never[]) => T;

/** An item with its step written out, held by no schema. */
type LeftItem = Omit<Item, "step"> & { step?: unknown };
interface LeftBranch {
  items: LeftItem[];
  eventCount: number;
}
/** A history out of its editor. */
export interface LeftHistory {
  done: LeftBranch;
  undone: LeftBranch;
  prevRanges: readonly number[] | null;
}

/** prosemirror-history's plugin, known by its config (its key is private). */
function isHistory(plugin: Plugin): boolean {
  const { config } = plugin.spec as { config?: { newGroupDelay?: unknown } };
  return config?.newGroupDelay !== undefined;
}

export const historyOf = (state: EditorState) => {
  const plugin = state.plugins.find(isHistory);
  const at = plugin?.getState(state) as HistoryState | undefined;
  return plugin && at ? { plugin, at } : null;
};

const leave = (branch: Branch<Item>): LeftBranch => {
  const items: LeftItem[] = [];
  branch.items.forEach((item) =>
    items.push({ ...item, step: item.step?.toJSON() }),
  );
  return { items, eventCount: branch.eventCount };
};

/** `state`'s undo and redo history, to keep past its editor; null with none. */
export function leaveHistory(state: EditorState): LeftHistory | null {
  const at = historyOf(state)?.at;
  if (!at || at.done.eventCount + at.undone.eventCount === 0) return null;
  return {
    done: leave(at.done),
    undone: leave(at.undone),
    prevRanges: at.prevRanges,
  };
}

// The library's item class, taken off an edit made in a scrap editor.
let itemClass: Class<Item> | null = null;
function anItem(): Class<Item> {
  if (itemClass) return itemClass;
  const schema = new Schema({ nodes: { doc: { content: "text*" }, text: {} } });
  const scrap = EditorState.create({ schema, plugins: [history()] });
  const edited = scrap.apply(scrap.tr.insertText("a"));
  historyOf(edited)!.at.done.items.forEach(
    (item) => (itemClass ??= item.constructor as Class<Item>),
  );
  return itemClass!;
}

/** `left` as a history state of the library's, on an empty one's classes. */
function enter(left: LeftHistory, fresh: HistoryState, schema: Schema) {
  const Branch = fresh.done.constructor as new (
    items: Rope<Item>,
    eventCount: number,
  ) => Branch<Item>;
  const State = fresh.constructor as new (
    done: Branch<Item>,
    undone: Branch<Item>,
    prevRanges: readonly number[] | null,
    prevTime: number,
    prevComposition: number,
  ) => HistoryState;
  // cast: prosemirror-history's Item class is not exported.
  const Item = anItem() as unknown as new (
    map: StepMap,
    step: Step | undefined,
    selection: unknown,
    mirrorOffset: number | undefined,
  ) => Item;
  const branch = (from: LeftBranch) =>
    new Branch(
      fresh.undone.items.append(
        from.items.map(
          (item) =>
            new Item(
              item.map,
              item.step === undefined
                ? undefined
                : Step.fromJSON(schema, item.step),
              item.selection,
              item.mirrorOffset,
            ),
        ),
      ),
      from.eventCount,
    );
  // Its last edit is closed: the next key starts a step of its own.
  return new State(
    branch(left.done),
    branch(left.undone),
    left.prevRanges,
    0,
    -1,
  );
}

/** The history plugin, starting from `left` where there is one. */
export function historyFrom(
  config: Parameters<typeof history>[0],
  left: LeftHistory | null,
): Plugin {
  const plugin = history(config);
  const field = plugin.spec.state;
  if (!left || !field) return plugin;
  const init = field.init;
  field.init = function (stateConfig, instance) {
    const fresh = init.call(this, stateConfig, instance) as HistoryState;
    try {
      return enter(left, fresh, instance.schema);
    } catch {
      return fresh;
    }
  };
  return plugin;
}

/** The transaction that gives `state`, its history still empty, `left` as
 *  its history: nothing in the document changes. Null when it can't. */
export function takeHistory(
  state: EditorState,
  left: LeftHistory,
): Transaction | null {
  const found = historyOf(state);
  if (!found || found.at.done.eventCount + found.at.undone.eventCount > 0)
    return null;
  try {
    const historyState = enter(left, found.at, state.schema);
    return state.tr
      .setMeta(found.plugin.spec.key!, { historyState })
      .setMeta("addToHistory", false);
  } catch {
    return null;
  }
}

/** A selection bookmark as the file keeps it. */
const point = (anchor: number, head: number) => ({
  anchor,
  head,
  map: (mapping: { map(pos: number): number }) =>
    point(mapping.map(anchor), mapping.map(head)),
  resolve(doc: ProseNode) {
    const at = (pos: number) =>
      doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
    return TextSelection.between(at(anchor), at(head));
  },
});

/** `left` as text for a file, about `bytes` long at most: past it the
 *  oldest undo events go first, then the redo events that would come
 *  last, as the editor's own budget trims them (history-budget.ts). */
export function writeHistory(left: LeftHistory, bytes = Infinity): string {
  const branch = (from: LeftBranch) =>
    from.items.map((item) => {
      // Replace All's map keeps its ranges as an Int32Array.
      // cast: `ranges` is StepMap's private field.
      const map = item.map as unknown as {
        ranges: ArrayLike<number>;
        inverted: boolean;
      };
      const at = item.selection as
        { anchor?: number; head?: number } | undefined;
      return {
        map: [Array.from(map.ranges), map.inverted],
        step: item.step,
        selection: at && [at.anchor ?? 0, at.head ?? at.anchor ?? 0],
        mirrorOffset: item.mirrorOffset,
      };
    });
  const sizes = new Map<object, number>();
  const size = (item: object) => {
    let n = sizes.get(item);
    if (n === undefined)
      sizes.set(item, (n = bytesOf.encode(JSON.stringify(item)).length + 1));
    return n;
  };
  const total = (items: object[]) => items.reduce((t, i) => t + size(i), 0);
  const within = (items: WrittenItem[], eventCount: number, room: number) => {
    const { cut, events } = cutFor<WrittenItem>(
      (visit) => items.every((item, i) => visit(item, i) !== false),
      size,
      eventCount,
      total(items) - room,
    );
    return { eventCount: eventCount - events, items: items.slice(cut) };
  };
  const write = (done: object, undone: object) =>
    JSON.stringify({
      format: FORMAT,
      done,
      undone,
      prevRanges: left.prevRanges,
    });
  // What the file holds besides the items, at most.
  const bare = (from: LeftBranch) => ({
    eventCount: from.eventCount,
    items: [],
  });
  const room =
    bytes - bytesOf.encode(write(bare(left.done), bare(left.undone))).length;
  const undoneItems = branch(left.undone);
  const done = within(
    branch(left.done),
    left.done.eventCount,
    room - total(undoneItems),
  );
  const undone = within(
    undoneItems,
    left.undone.eventCount,
    room - total(done.items),
  );
  return write(done, undone);
}

type WrittenItem = { selection?: unknown };
const bytesOf = new TextEncoder();

/** Where a history branch's items are cut to bring it down to `bytes`:
 *  the first item kept, its oldest events gone first and its newest always
 *  kept, and how many events go; 0 when it fits. An event starts at the
 *  item that holds its selection. `each` visits the items oldest first
 *  until the visit returns false. */
export function cutFor<T extends { selection?: unknown }>(
  each: (visit: (item: T, i: number) => boolean | undefined) => void,
  weight: (item: T) => number,
  eventCount: number,
  over: number,
): { cut: number; events: number } {
  if (over <= 0 || eventCount <= 1) return { cut: 0, events: 0 };
  let cut = 0;
  let events = 0;
  each((item, i) => {
    if (item.selection !== undefined && i > 0) {
      if (over <= 0 || events === eventCount - 1) {
        cut = i;
        return false;
      }
    }
    over -= weight(item);
    if (item.selection !== undefined) events++;
    return undefined;
  });
  return cut === 0 ? { cut: 0, events: 0 } : { cut, events };
}

const FORMAT = 2;

/** The history a file's text holds; null when it isn't one of these. */
export function readHistory(text: string): LeftHistory | null {
  try {
    const kept = JSON.parse(text) as {
      format?: number;
      done: FileBranch;
      undone: FileBranch;
      prevRanges: number[] | null;
    };
    if (kept.format !== FORMAT) return null;
    const branch = (from: FileBranch): LeftBranch => ({
      eventCount: from.eventCount,
      items: from.items.map((item) => ({
        map: new StepMap(item.map[0], item.map[1]),
        step: item.step ?? undefined,
        selection: item.selection
          ? point(item.selection[0], item.selection[1])
          : undefined,
        mirrorOffset: item.mirrorOffset ?? undefined,
      })),
    });
    return {
      done: branch(kept.done),
      undone: branch(kept.undone),
      prevRanges: kept.prevRanges,
    };
  } catch {
    return null;
  }
}
interface FileBranch {
  eventCount: number;
  items: {
    map: [number[], boolean];
    step?: unknown;
    selection?: [number, number] | null;
    mirrorOffset?: number | null;
  }[];
}
