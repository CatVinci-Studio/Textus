import { Plugin, type EditorState } from "@milkdown/kit/prose/state";
import type { Step, StepMap } from "@milkdown/kit/prose/transform";
import type { EditorView } from "@milkdown/kit/prose/view";
import { memoryLimits } from "../utils/memory-policy";
import { holdsMemory } from "../utils/memory-table";
import {
  historyOf,
  type Branch,
  type HistoryState,
  type Item,
} from "./left-history";

// Undo history kept by its size, not by its count of events: a hundred
// keystrokes weigh nothing, a hundred Replace Alls of a long document
// weighed a gigabyte. Past the editor's budget (memory-policy.ts) the
// oldest events go; the newest is always kept, so what was just done can
// be undone whatever its size.

/** An item, its map and its step as objects, before what they hold. */
const ITEM_BYTES = 96;
/** A step that keeps no content (a mark added, an attribute set). */
const STEP_BYTES = 64;

const weights = new WeakMap<Item, number>();

const mapWeight = (map: StepMap) =>
  (map as { weight?: number }).weight ??
  // cast: `ranges` is StepMap's private field.
  (map as unknown as { ranges: ArrayLike<number> }).ranges.length * 8;

function stepWeight(step: Step | undefined): number {
  if (!step) return 0;
  const { weight, slice } = step as {
    weight?: number;
    slice?: { size: number };
  };
  if (weight !== undefined) return weight;
  return STEP_BYTES + (slice ? slice.size * 2 : 0);
}

/** Roughly the bytes `item` keeps. */
function itemWeight(item: Item): number {
  let weight = weights.get(item);
  if (weight === undefined) {
    weight = ITEM_BYTES + mapWeight(item.map) + stepWeight(item.step);
    weights.set(item, weight);
  }
  return weight;
}

export function branchWeight(branch: Branch<Item>): number {
  let total = 0;
  branch.items.forEach((item) => {
    total += itemWeight(item);
  });
  return total;
}

/** `branch` without its oldest events, down to `bytes` or to its newest
 *  event. An event starts at the item that holds its selection. */
function trimmed(branch: Branch<Item>, bytes: number): Branch<Item> {
  let over = branchWeight(branch) - bytes;
  if (over <= 0 || branch.eventCount <= 1) return branch;
  let cut = 0;
  let events = 0;
  branch.items.forEach((item, i) => {
    if (item.selection !== undefined && i > 0) {
      if (over <= 0 || events === branch.eventCount - 1) {
        cut = i;
        return false;
      }
    }
    over -= itemWeight(item);
    if (item.selection !== undefined) events++;
    return undefined;
  });
  if (cut === 0) return branch;
  const Made = branch.constructor as new (
    items: Branch<Item>["items"],
    eventCount: number,
  ) => Branch<Item>;
  return new Made(branch.items.slice(cut), branch.eventCount - events);
}

/** `state` within `bytes`: the oldest undo events go first, then the redo
 *  events that would come last. */
export function withinBudget(state: HistoryState, bytes: number): HistoryState {
  const undone = branchWeight(state.undone);
  const done = trimmed(state.done, Math.max(0, bytes - undone));
  const redo = trimmed(state.undone, Math.max(0, bytes - branchWeight(done)));
  if (done === state.done && redo === state.undone) return state;
  const Made = state.constructor as new (
    done: Branch<Item>,
    undone: Branch<Item>,
    prevRanges: readonly number[] | null,
    prevTime: number,
    prevComposition: number,
  ) => HistoryState;
  return new Made(
    done,
    redo,
    state.prevRanges,
    state.prevTime,
    state.prevComposition,
  );
}

/** The history plugin, held to the editor's budget each time an event is
 *  added or moved between undo and redo. */
export function budgeted(plugin: Plugin): Plugin {
  const field = plugin.spec.state;
  if (!field) return plugin;
  const apply = field.apply;
  field.apply = function (tr, value, old, next) {
    const before = value as HistoryState;
    const after = apply.call(this, tr, value, old, next) as HistoryState;
    if (
      after === before ||
      (after.done.eventCount === before.done.eventCount &&
        after.undone.eventCount === before.undone.eventCount)
    )
      return after;
    return withinBudget(after, memoryLimits().historyBytes);
  };
  return plugin;
}

// The table's view of every live editor's history.
const live = new Set<EditorView>();
holdsMemory("undo history", () => {
  let entries = 0;
  let bytes = 0;
  for (const view of live) {
    const at = historyOf(view.state)?.at;
    if (!at) continue;
    entries += at.done.eventCount + at.undone.eventCount;
    bytes += branchWeight(at.done) + branchWeight(at.undone);
  }
  return { entries, bytes };
});

/** Lists the editor's history in the memory table while it lives. */
export const historyListed = new Plugin({
  view(view) {
    if (import.meta.env.DEV) live.add(view);
    return { destroy: () => live.delete(view) };
  },
});

/** Roughly the bytes `state`'s undo history keeps. */
export function historyWeight(state: EditorState): number {
  const at = historyOf(state)?.at;
  return at ? branchWeight(at.done) + branchWeight(at.undone) : 0;
}
