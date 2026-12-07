import { registerBlockType } from "../../../editor/block-types/block-type";
import { widgetButton } from "../../../editor/widget-button";
import { pluginSyntax } from "./plugin-syntax";
import { drawnBlocks } from "./plugin-block-pictures";
import { watchPressedBlocks } from "../../../panels/plugins/views/pressed-blocks";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Ctx } from "@milkdown/kit/ctx";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import {
  Decoration,
  DecorationSet,
  type EditorView,
} from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { cachedDocument } from "../../../editor/markdown/doc-markdown";
import { touchesNode } from "../../../editor/changed-ranges";
import { scopedWidget } from "../../../editor/scoped-view";
import type { Scope } from "../../../platform/utils/scope";
import { drawWhileNear } from "../../../editor/lazy/draw-when-visible";
import { currentStrings } from "../../../platform/i18n/current";
import {
  codeBlockFrameless,
  codeBlockPlugin,
  hasCodeBlockLanguages,
  onCodeBlockLanguages,
  parseFenceMeta,
} from "../../../panels/plugins/contributions/code-blocks";
import type { CodeBlockSeen } from "../../../panels/plugins/manager";
import { PluginCodeBlock } from "../../../panels/plugins/views/plugin-views";
import { framePlaceholder } from "../../../panels/plugins/views/frame-heights";
import { watchSize } from "../../../ui/scroll/scroll-owner";
import { zoomAt } from "../../../ui/zoom/tab-zoom";
import { setDrawnBlocks } from "../../../panels/export/drawn-blocks";
import "./plugin-code-blocks.css";
import { markChangeSource } from "../../../editor/change-source";
import { addBlockFold } from "../../../editor/fold/block-fold";
import { setDrawnBlockActions } from "../../../editor/drawn-block-actions";
import {
  BLOCK_ZOOMS,
  followPaneWidth,
  layoutOf,
  setBlockLayout,
  type BlockLayout,
} from "./block-layout";
import {
  pluginName,
  pluginsSnapshot,
} from "../../../panels/plugins/store/plugin-records";
import { PLUGIN_CODE_REST_MS } from "../../../platform/utils/timing";

/** What a folded block says it is: its plugin's name. */
function blockName(plugin: string): string {
  const record = pluginsSnapshot().records.find((r) => r.id === plugin);
  return record ? pluginName(record) : plugin;
}

/** The drawings, and the block whose source </> opened (its start), if any:
 *  only that one shows its source, until the caret leaves it. */
interface BlocksState {
  deco: DecorationSet;
  open: number | null;
}

const key = new PluginKey<BlocksState>("plugin-code-blocks");
const BLOCK_CLASS = "plugin-code-block";
const HIDDEN_SOURCE_CLASS = "plugin-code-source-hidden";
/** The block whose source shows: its drawing waits, hidden, as a diagram's
 *  does - one of the two at a time. */
const OPEN_SOURCE_CLASS = "plugin-code-source-open";
/** Narrower than this in its page's own px (the page draws at the
 *  document's zoom), a plugin's block (a database's table) is crowded. */
const NARROW_COLUMN = 480;

/** A drawn block's widget, while it is in the document. */
interface Drawn {
  root: Root;
  render: () => void;
}

/** Each drawn block's way to stop holding the page as it resizes. */
const resizeHolds = new WeakMap<Node, () => void>();

const touchesCode = (tr: Transaction) =>
  touchesNode(tr, (node) => node.type.name === "code_block");

/**
 * Code blocks plugins draw: the plugin's page below the fenced block, made
 * once in sight. The source hides while the caret is elsewhere. A widget is
 * keyed by language and index, not source, so typing tells the plugin the
 * new source instead of remaking the page.
 */
function pluginCodeBlocks(docPath: { readonly current: string | null }) {
  setDrawnBlocks(drawnBlocks(`.${BLOCK_CLASS}`, HIDDEN_SOURCE_CLASS));
  return $prose((ctx) => {
    const drawn = new Map<string, Drawn>();

    function decorations(
      state: EditorState,
      open: number | null,
    ): DecorationSet {
      if (!hasCodeBlockLanguages()) return DecorationSet.empty;
      const seen = new Map<string, number>();
      const out: Decoration[] = [];
      state.doc.descendants((node, pos) => {
        // A paragraph's or heading's words hold no code block.
        if (node.type.name !== "code_block") return !node.isTextblock;
        const language = String(node.attrs.language ?? "").toLowerCase();
        const plugin = language && codeBlockPlugin(language);
        if (!plugin) return false;
        const n = (seen.get(language) ?? 0) + 1;
        seen.set(language, n);
        const end = pos + node.nodeSize;
        out.push(
          Decoration.node(pos, end, {
            class: pos === open ? OPEN_SOURCE_CLASS : HIDDEN_SOURCE_CLASS,
          }),
        );
        // The document's own: another note's block of this place keeps
        // its own state (the view a database block shows) and fold.
        const widget = `${docPath.current ?? ""}\n${plugin}:${language}:${n}`;
        out.push(
          scopedWidget(
            end,
            (view, getPos, scope) =>
              draw(view, getPos, scope, plugin, language, widget),
            {
              side: 1,
              key: widget,
              destroy: (node) => {
                resizeHolds.get(node)?.();
                resizeHolds.delete(node);
                const gone = drawn.get(widget);
                drawn.delete(widget);
                // Not while ProseMirror is drawing: React unmounts on its
                // own turn.
                if (gone) queueMicrotask(() => gone.root.unmount());
              },
            },
          ),
        );
        return false;
      });
      return DecorationSet.create(state.doc, out);
    }

    function draw(
      view: EditorView,
      getPos: () => number | undefined,
      scope: Scope,
      plugin: string,
      language: string,
      widget: string,
    ): HTMLElement {
      const el = document.createElement("div");
      el.className = `${BLOCK_CLASS} tx-reveal-host`;
      if (codeBlockFrameless(language))
        el.classList.add(`${BLOCK_CLASS}-plain`);
      el.dataset.language = language;
      el.contentEditable = "false";
      el.append(editButton(view, getPos));
      watchPressedBlocks(`.${BLOCK_CLASS}`);
      // Its width and size, as its fence says; kept up as the fence changes.
      let layout = layoutOf({});
      let stopWide = () => {};
      const lay = (next: BlockLayout) => {
        if (next.wide !== layout.wide) {
          stopWide();
          stopWide = next.wide ? followPaneWidth(el, view.dom) : () => {};
          el.toggleAttribute("data-wide", next.wide);
        }
        layout = next;
      };
      // As wide as its page's content asks, from the text's left edge on
      // to the page's right one (plugin-code-blocks.css).
      const fitWidth = (width: number | null) => {
        el.toggleAttribute("data-want-width", width !== null);
        if (width === null) el.style.removeProperty("--frame-want");
        else el.style.setProperty("--frame-want", `${width}px`);
      };
      const initial = blockAt(ctx, view, getPos, language);
      if (initial) lay(layoutOf(initial.meta));
      setDrawnBlockActions(el, {
        editSource: () => openSource(view, getPos),
        remove: () => removeBlock(view, getPos),
        get layout() {
          return {
            ...layout,
            zooms: BLOCK_ZOOMS,
            set: (patch: Partial<BlockLayout>) =>
              setBlockLayout(view, getPos, patch, layout),
          };
        },
      });
      const holder = document.createElement("div");
      holder.className = "plugin-code-holder";
      // At its page's last height from the start, while it waits to come
      // near, while React draws it and until its page says its height.
      holder.append(framePlaceholder(widget));
      let stopHold = () => {};
      el.append(holder);
      // Folded as Textus folds drawn blocks: by the document and its place.
      // In a column too narrow for it, it starts folded to its line.
      addBlockFold(
        el,
        blockName(plugin),
        widget,
        view.dom.clientWidth > 0 &&
          view.dom.clientWidth / zoomAt(view.dom) < NARROW_COLUMN,
      );
      // A plugin's frame is heavy: drawn near the screen, let go far from
      // it (its state kept through setWebviewState).
      drawWhileNear(
        el,
        scope,
        view.dom,
        () => {
          // Let go and drawn again, its room comes back first.
          holder.replaceChildren(framePlaceholder(widget));
          stopHold = watchSize(holder);
          const root = createRoot(holder);
          const render = () => {
            const seen = blockAt(ctx, view, getPos, language);
            if (!seen) return;
            lay(layoutOf(seen.meta));
            root.render(
              createElement(PluginCodeBlock, {
                plugin,
                widget,
                seen,
                zoom: layout.zoom,
                fitWidth,
                setSource: (source: string) => setSource(view, getPos, source),
              }),
            );
          };
          drawn.set(widget, { root, render });
          render();
        },
        () => {
          stopHold();
          drawn.get(widget)?.root.unmount();
          drawn.delete(widget);
        },
      );
      resizeHolds.set(el, () => stopHold());
      return el;
    }

    // The block's source as the plugin sees it, as typing pauses.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const block of drawn.values()) block.render();
      }, PLUGIN_CODE_REST_MS);
    };

    function blockAt(
      ctx: Ctx,
      view: EditorView,
      getPos: () => number | undefined,
      language: string,
    ): CodeBlockSeen | null {
      const end = getPos();
      if (end === undefined) return null;
      const doc = view.state.doc;
      const node = doc.resolve(end).nodeBefore;
      if (node?.type.name !== "code_block") return null;
      const top = doc.resolve(end - node.nodeSize).index(0);
      return {
        language,
        source: node.textContent,
        meta: parseFenceMeta(String(node.attrs.meta ?? "")),
        path: docPath.current,
        block: cachedDocument(ctx, doc).blocks[top]?.id ?? "",
      };
    }

    return new Plugin<BlocksState>({
      key,
      state: {
        init: (_config, state) => ({
          deco: decorations(state, null),
          open: null,
        }),
        apply(tr, prev, _old, state) {
          const meta = tr.getMeta(key) as
            { open?: number | null } | true | undefined;
          let open =
            meta && meta !== true && meta.open !== undefined
              ? meta.open
              : prev.open === null
                ? null
                : tr.mapping.map(prev.open);
          // The caret has left the opened block: its source hides again.
          if (open !== null && !holds(state, open)) open = null;
          if (meta || open !== prev.open || (tr.docChanged && touchesCode(tr)))
            return { deco: decorations(state, open), open };
          if (tr.docChanged)
            return { deco: prev.deco.map(tr.mapping, tr.doc), open };
          return prev;
        },
      },
      props: {
        decorations: (state) => key.getState(state)?.deco,
        handleKeyDown: (view, event) => {
          if (event.key !== "Escape") return false;
          if ((key.getState(view.state)?.open ?? null) === null) return false;
          closeSource(view);
          return true;
        },
      },
      // The caret never rests in a drawn block's hidden source: it steps
      // over it, the way it came. Only </> opens the source.
      appendTransaction(trs, old, state) {
        if (!trs.some((tr) => tr.selectionSet || tr.docChanged)) return null;
        const open = key.getState(state)?.open ?? null;
        const { $head } = state.selection;
        for (let d = $head.depth; d > 0; d--) {
          const node = $head.node(d);
          if (node.type.name !== "code_block") continue;
          const start = $head.before(d);
          const language = String(node.attrs.language ?? "").toLowerCase();
          if (start === open || !language || !codeBlockPlugin(language))
            return null;
          const forward = old.selection.head <= start;
          const at = forward
            ? Selection.near(state.doc.resolve(start + node.nodeSize), 1)
            : Selection.near(state.doc.resolve(start), -1);
          return state.tr.setSelection(at);
        }
        return null;
      },
      view(view) {
        // A plugin turned on or off: its blocks drawn, or back to source.
        const stop = onCodeBlockLanguages(() =>
          view.dispatch(view.state.tr.setMeta(key, true)),
        );
        let done: HTMLElement | null = null;
        return {
          update(_view, prevState) {
            if (drawn.size && !prevState.doc.eq(view.state.doc)) tell();
            done = placeDone(
              view,
              key.getState(view.state)?.open ?? null,
              done,
            );
          },
          destroy() {
            stop();
            clearTimeout(timer);
          },
        };
      },
    });
  });
}

/** Whether the selection is inside the code block that starts at `start`. */
function holds(state: EditorState, start: number): boolean {
  const node = state.doc.nodeAt(start);
  if (node?.type.name !== "code_block") return false;
  const { from, to } = state.selection;
  return from > start && to < start + node.nodeSize;
}

/** CodeBlock.setSource: the block's text, as one undo step. */
function setSource(
  view: EditorView,
  getPos: () => number | undefined,
  source: string,
): boolean {
  const end = getPos();
  if (end === undefined) return false;
  const node: ProseNode | null | undefined =
    view.state.doc.resolve(end).nodeBefore;
  if (node?.type.name !== "code_block") return false;
  const start = end - node.nodeSize;
  view.dispatch(
    markChangeSource(
      view.state.tr.replaceWith(
        start + 1,
        end - 1,
        source ? view.state.schema.text(source) : Fragment.empty,
      ),
      "plugin",
    ),
  );
  return true;
}

/** The drawing's corner button: the caret into its source. */
function editButton(
  view: EditorView,
  getPos: () => number | undefined,
): HTMLButtonElement {
  const button = widgetButton("tx-reveal plugin-code-edit", "</>", () =>
    openSource(view, getPos),
  );
  const label = currentStrings().codeBlockEditSource;
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}

/** The code block a drawing (its widget at `getPos`) is drawn from. */
function blockBefore(
  view: EditorView,
  getPos: () => number | undefined,
): { start: number; end: number } | null {
  const end = getPos();
  const node =
    end === undefined ? null : view.state.doc.resolve(end).nodeBefore;
  if (end === undefined || node?.type.name !== "code_block") return null;
  return { start: end - node.nodeSize, end };
}

/** The caret into the drawing's source, which shows until it leaves. */
function openSource(view: EditorView, getPos: () => number | undefined) {
  const block = blockBefore(view, getPos);
  if (!block) return;
  view.dispatch(
    view.state.tr
      .setSelection(TextSelection.create(view.state.doc, block.start + 1))
      .setMeta(key, { open: block.start }),
  );
  view.focus();
}

/** The opened source hidden again, the caret just after its drawing. */
function closeSource(view: EditorView) {
  const open = key.getState(view.state)?.open ?? null;
  const node = open === null ? null : view.state.doc.nodeAt(open);
  if (open === null || !node) return;
  const after = view.state.doc.resolve(open + node.nodeSize);
  view.dispatch(
    view.state.tr
      .setSelection(Selection.near(after, 1))
      .setMeta(key, { open: null }),
  );
  view.focus();
}

/** The whole block - source and drawing - out of the document. */
function removeBlock(view: EditorView, getPos: () => number | undefined) {
  const block = blockBefore(view, getPos);
  if (block) view.dispatch(view.state.tr.delete(block.start, block.end));
}

/** The opened source's way back to its drawing (Esc does the same): last
 *  of the code block's own tools, at their right. Only the open block has
 *  it, found by its place: a look through the whole page for every
 *  block's tools cost each keystroke in a long document. `open` is the
 *  block's start; returns the button, given back next time as `placed`. */
export function placeDone(
  view: EditorView,
  open: number | null,
  placed: HTMLElement | null,
): HTMLElement | null {
  const block = open === null ? null : view.nodeDOM(open);
  const actions =
    block instanceof HTMLElement && block.classList.contains(OPEN_SOURCE_CLASS)
      ? block.querySelector<HTMLElement>(".code-block-actions")
      : null;
  if (placed && placed.parentElement === actions) return placed;
  placed?.remove();
  if (!actions) return null;
  const button = doneButton(view);
  actions.append(button);
  return button;
}

function doneButton(view: EditorView): HTMLElement {
  return widgetButton(
    "block-pill plugin-code-done",
    currentStrings().codeBlockDone,
    () => closeSource(view),
  );
}

// What plugins draw in the text - their blocks and their inline syntax -
// is one registered kind of block: every editor and read-only view made
// after this module loads draws it.
registerBlockType({
  name: "plugin block",
  draws: ({ docPath }) => [pluginCodeBlocks(docPath), pluginSyntax],
});
