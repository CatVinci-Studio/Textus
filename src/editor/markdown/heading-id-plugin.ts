import { numberRepeats } from "./link-target";
import {
  ParserReady,
  editorStateTimerCtx,
  parserCtx,
} from "@milkdown/kit/core";
import { createTimer, type MilkdownPlugin } from "@milkdown/kit/ctx";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import { ReplaceStep, type StepMap } from "@milkdown/kit/prose/transform";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { shownText } from "./link-source";
import { nodesBetween } from "../top-level-blocks";
import { headingSlug } from "./link-target";

const isHeading = (node: ProseNode) => node.type.name === "heading";

/** A heading's id: its slug as links and GitHub write it, from its text as
 *  it reads (a link's source would put its URL in the id), so an exported
 *  page's `#anchor` lands. */
const headingId = (node: ProseNode) => headingSlug(shownText(node));

/** Whether a step's ranges reach a heading in the documents before and
 *  after it: each looked at from its first block. */
function stepTouches(
  map: StepMap,
  before: ProseNode,
  after: ProseNode,
): boolean {
  let found = false;
  map.forEach((oldStart, oldEnd, newStart, newEnd) => {
    if (found) return;
    const look = (doc: ProseNode, from: number, to: number) =>
      nodesBetween(doc, from, to, (node) => {
        if (isHeading(node)) found = true;
        return !found && !node.isTextblock;
      });
    look(before, oldStart, oldEnd);
    if (!found) look(after, newStart, newEnd);
  });
  return found;
}

/** Each heading's [from, to], in document order. */
function headingSpans(doc: ProseNode): [number, number][] {
  const spans: [number, number][] = [];
  doc.descendants((node, pos) => {
    if (isHeading(node)) spans.push([pos, pos + node.nodeSize]);
    return !node.isTextblock;
  });
  return spans;
}

/** Up to this many steps, each is looked at in its own documents; past it,
 *  finding each one's first block in each of them costs more. */
const FEW_STEPS = 16;

/** Whether `tr` wrote into a heading, or removed or added one. A plain
 *  replacement is checked against the headings' spans, kept in step,
 *  rather than walking each step's documents from the top: a Replace All
 *  of 35,000 matches spent over half a second on those walks, here and in
 *  the table of contents. */
export function touchesHeading(tr: Transaction): boolean {
  // A key or a paste: each step looked at where it wrote. Every heading's
  // span walked the whole document (into tables and lists) on each
  // keystroke, here and in the table of contents.
  if (tr.steps.length <= FEW_STEPS)
    return tr.steps.some((_step, i) =>
      stepTouches(
        tr.mapping.maps[i] as StepMap,
        tr.docs[i],
        tr.docs[i + 1] ?? tr.doc,
      ),
    );
  let spans: [number, number][] | null = null;
  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i];
    const map = tr.mapping.maps[i] as StepMap;
    if (!(step instanceof ReplaceStep)) {
      if (stepTouches(map, tr.docs[i], tr.docs[i + 1] ?? tr.doc)) return true;
      spans = null;
      continue;
    }
    spans ??= headingSpans(tr.docs[i]);
    // As the walk finds them: a heading reaching into [from, to) before,
    // or one the inserted slice holds after (any other heading the new
    // range reaches reached the old one).
    const { from, to, slice } = step;
    let first = 0;
    let last = spans.length;
    while (first < last) {
      const mid = (first + last) >> 1;
      if (spans[mid][1] > from) last = mid;
      else first = mid + 1;
    }
    if (first < spans.length && spans[first][0] < to) return true;
    let holds = false;
    slice.content.descendants((node) => {
      if (isHeading(node)) holds = true;
      return !holds && !node.isTextblock;
    });
    if (holds) return true;
    const shift = slice.size - (to - from);
    for (let k = first; k < spans.length; k++) {
      spans[k][0] += shift;
      spans[k][1] += shift;
    }
  }
  return false;
}

const key = new PluginKey<number>("heading-id");

type IdOf = (node: ProseNode) => string;

/** Each heading's id as it should be, in document order: the generator's,
 *  with "-1", "-2" for repeats, as headingIndex reads them. An empty
 *  heading has none. */
function eachId(
  doc: ProseNode,
  idOf: IdOf,
  visit: (node: ProseNode, pos: number, id: string) => void,
) {
  const found: { node: ProseNode; pos: number; id: string }[] = [];
  doc.descendants((node, pos) => {
    if (!isHeading(node)) return !node.isTextblock;
    if (node.textContent.trim().length === 0) return false;
    found.push({ node, pos, id: idOf(node) });
    return false;
  });
  const ids = numberRepeats(found.map((f) => f.id));
  found.forEach(({ node, pos }, i) => visit(node, pos, ids[i]));
}

/** `doc` with its headings' ids written in, sharing every block that holds
 *  no heading. */
export function withHeadingIds(doc: ProseNode, idOf: IdOf): ProseNode {
  const ids = new Map<number, string>();
  eachId(doc, idOf, (node, pos, id) => {
    if (node.attrs.id !== id) ids.set(pos, id);
  });
  if (ids.size === 0) return doc;
  const rebuild = (node: ProseNode, pos: number): ProseNode => {
    const id = ids.get(pos);
    if (id !== undefined)
      return node.type.create({ ...node.attrs, id }, node.content, node.marks);
    if (node.isTextblock || node.childCount === 0) return node;
    const children: ProseNode[] = [];
    let changed = false;
    node.forEach((child, offset) => {
      const next = rebuild(child, pos + 1 + offset);
      changed ||= next !== child;
      children.push(next);
    });
    return changed ? node.copy(Fragment.fromArray(children)) : node;
  };
  // The document has no opening token: its children start at 0.
  const children: ProseNode[] = [];
  doc.forEach((child, offset) => children.push(rebuild(child, offset)));
  return doc.copy(Fragment.fromArray(children));
}

/** `doc` with the ids the editor's parser gives its headings. */
export const withDocumentHeadingIds = (doc: ProseNode): ProseNode =>
  withHeadingIds(doc, headingId);

const HeadingIdsParsed = createTimer("HeadingIdsParsed");

/**
 * Gives a parsed document its heading ids before the editor opens it. Set
 * afterwards, they redrew every heading in one transaction as a long
 * document opened.
 */
export const headingIdsOnParse: MilkdownPlugin = (ctx) => {
  ctx.record(HeadingIdsParsed);
  ctx.update(editorStateTimerCtx, (timers) => timers.concat(HeadingIdsParsed));
  return async () => {
    await ctx.wait(ParserReady);
    const parse = ctx.get(parserCtx);
    ctx.set(parserCtx, (text) => withHeadingIds(parse(text), headingId));
    ctx.done(HeadingIdsParsed);
    return () => {
      ctx.clearTimer(HeadingIdsParsed);
    };
  };
};

// How long typing in a heading rests before its id follows: setting it
// lays a long page out again.
const SYNC_DELAY_MS = 300;

/**
 * Each heading's `id`, as Milkdown's syncHeadingIdPlugin gives it, but
 * recomputed only after a change to a heading, once typing rests (that
 * plugin walked the whole document after every change).
 */
export const headingIdPlugin = $prose(() => {
  const sync = (view: EditorView) => {
    const tr = view.state.tr.setMeta("addToHistory", false).setMeta(key, true);
    eachId(view.state.doc, headingId, (node, pos, id) => {
      if (node.attrs.id !== id)
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, id });
    });
    if (tr.docChanged) view.dispatch(tr);
  };
  return new Plugin<number>({
    key,
    state: {
      init: () => 0,
      // Its own id updates don't count.
      apply: (tr, count) =>
        tr.docChanged && !tr.getMeta(key) && touchesHeading(tr)
          ? count + 1
          : count,
    },
    view: (view) => {
      let synced = key.getState(view.state);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const later = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (view.isDestroyed) return;
          // Not mid-composition: the attr change would redraw the heading under the
          // input method.
          if (view.composing) return later();
          synced = key.getState(view.state);
          sync(view);
        }, SYNC_DELAY_MS);
      };
      sync(view);
      return {
        update: (view) => {
          if (key.getState(view.state) !== synced) later();
        },
        destroy: () => clearTimeout(timer),
      };
    },
  });
});
