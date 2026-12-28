import {
  EditorViewReady,
  InitReady,
  SerializerReady,
  prosePluginsCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import { type Ctx, createSlice, type MilkdownPlugin } from "@milkdown/kit/ctx";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type Selection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import {
  TELL_REST_MOST_MS,
  TELL_REST_MS,
  TELL_REST_PER_COST,
  TELL_SIZE_PER_MS,
} from "../platform/utils/timing";

/**
 * The editor's mounted, updated, selection and destroy callbacks, as
 * Milkdown's listener plugin gives them, without its whole-document
 * serialize as each editor is built: Markdown is written only for a
 * `markdownUpdated` listener, and only once the document changes.
 */
class Listeners {
  readonly list = {
    mounted: [] as ((ctx: Ctx) => void)[],
    updated: [] as ((ctx: Ctx, doc: ProseNode, prev: ProseNode) => void)[],
    markdownUpdated: [] as ((ctx: Ctx, markdown: string) => void)[],
    selectionUpdated: [] as ((ctx: Ctx, selection: Selection) => void)[],
    /** The view has drawn a new state: its DOM and selection are it. */
    drawn: [] as ((view: EditorView) => void)[],
    destroy: [] as ((ctx: Ctx) => void)[],
  };
  mounted(fn: (ctx: Ctx) => void) {
    this.list.mounted.push(fn);
    return this;
  }
  updated(fn: (ctx: Ctx, doc: ProseNode, prev: ProseNode) => void) {
    this.list.updated.push(fn);
    return this;
  }
  markdownUpdated(fn: (ctx: Ctx, markdown: string) => void) {
    this.list.markdownUpdated.push(fn);
    return this;
  }
  selectionUpdated(fn: (ctx: Ctx, selection: Selection) => void) {
    this.list.selectionUpdated.push(fn);
    return this;
  }
  drawn(fn: (view: EditorView) => void) {
    this.list.drawn.push(fn);
    return this;
  }
  destroy(fn: (ctx: Ctx) => void) {
    this.list.destroy.push(fn);
    return this;
  }
}

export const listenerCtx = createSlice(new Listeners(), "textusListener");

/** How long typing rests before a change is told, by what telling last
 *  took (ms): a stall on a large block is a small share of the time. */
export const quietFor = (cost: number) =>
  Math.min(
    TELL_REST_MOST_MS,
    Math.max(TELL_REST_MS, cost * TELL_REST_PER_COST),
  );

export const listener: MilkdownPlugin = (ctx) => {
  ctx.inject(listenerCtx, new Listeners());
  return async () => {
    await ctx.wait(InitReady);
    await ctx.wait(SerializerReady);
    const { list } = ctx.get(listenerCtx);
    let prevDoc: ProseNode | null = null;
    let latest: ProseNode | null = null;
    let prevSelection: Selection | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cost = 0;
    const tell = () => {
      timer = null;
      const doc = latest;
      latest = null;
      if (!doc || !prevDoc || prevDoc.eq(doc)) return;
      const prev = prevDoc;
      prevDoc = doc;
      const start = performance.now();
      for (const fn of list.updated) fn(ctx, doc, prev);
      if (list.markdownUpdated.length) {
        const markdown = ctx.get(serializerCtx)(doc);
        for (const fn of list.markdownUpdated) fn(ctx, markdown);
      }
      cost = performance.now() - start;
    };
    const plugin = new Plugin({
      key: new PluginKey("TEXTUS_LISTENER"),
      view: (view) => ({
        update: () => {
          for (const fn of list.drawn) fn(view);
        },
        destroy: () => {
          if (timer) clearTimeout(timer);
          for (const fn of list.destroy) fn(ctx);
        },
      }),
      state: {
        init: (_, instance) => {
          prevDoc = instance.doc;
        },
        apply: (tr) => {
          const selection = tr.selection;
          if (!prevSelection || !selection.eq(prevSelection)) {
            prevSelection = selection;
            for (const fn of list.selectionUpdated) fn(ctx, selection);
          }
          if (!(tr.docChanged || tr.storedMarksSet)) return;
          if (tr.getMeta("addToHistory") === false) return;
          latest = tr.doc;
          if (timer) clearTimeout(timer);
          const block = selection.$head.depth
            ? selection.$head.node(1).nodeSize
            : 0;
          timer = setTimeout(
            tell,
            quietFor(Math.max(cost, block / TELL_SIZE_PER_MS)),
          );
        },
      },
    });
    ctx.update(prosePluginsCtx, (plugins) => plugins.concat(plugin));
    await ctx.wait(EditorViewReady);
    for (const fn of list.mounted) fn(ctx);
  };
};
