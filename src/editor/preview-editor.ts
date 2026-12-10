import { Editor, editorViewCtx } from "@milkdown/kit/core";
import { parseMarkdownSource } from "./markdown/parse-markdown-source";
import { replaceChanged } from "./replace-changed";
import { pastReadOnly, setReadOnly } from "./read-only-plugin";
import { loadSettings } from "../platform/prefs/settings-store";
import type { Settings } from "../platform/prefs/SettingsContext";
import "./preview-editor.css";
import { blockTypesLoaded } from "./block-types/block-type";
import { normalizeMathDelimiters } from "../platform/utils/markdown-math";
import type { Ctx } from "@milkdown/kit/ctx";
import {
  parseChange,
  parseWhole,
  placesIn,
  type PreviewParse,
} from "./preview-parse";
import { blocksOf } from "./lazy/lazy-blocks-drawer";
import { topLevelStarts } from "./top-level-blocks";

/**
 * Markdown drawn by the editor itself, read-only, every syntax drawn - an
 * embedded note or a card shows what the document shows, from the same
 * parser and plugins. `update` draws new text over it, only the blocks
 * that changed; `destroy` lets it go.
 */
export async function drawPreview(
  root: HTMLElement,
  markdown: string,
  docPath: string | null,
  /** What a screen reader calls it. */
  label: () => string,
  /** The settings it draws by, live; else as stored now. */
  settings: { readonly current: Settings } = { current: loadSettings() },
  /** A page of its own (the split view's), not part of one. */
  page = false,
): Promise<PreviewHandle> {
  // Loaded here, not imported: the editor's own embeds and hover cards
  // draw previews, so a static import would loop back to them.
  const { configureEditorRoot, withEditorCore } =
    await import("./editor-extensions");
  const docPathRef = { current: docPath };
  root.classList.add("editor-preview");
  root.classList.toggle("editor-preview-inline", !page);
  // What the layer above draws (plugins' blocks) is loaded with the first
  // preview, not with the window.
  await blockTypesLoaded();
  const editor = withEditorCore(
    Editor.make().config((ctx) =>
      configureEditorRoot(ctx, root, normalizeMathDelimiters(markdown), label),
    ),
    {
      settings,
      docPath: docPathRef,
      onImagePasteError: () => "",
      requestImageName: async () => null,
      preview: true,
    },
  );
  await editor.create();
  editor.action((ctx) => setReadOnly(ctx.get(editorViewCtx), true));
  // The text as last read, block by block: the next is read only where it
  // changed (preview-parse). Unknown until the first update after the
  // editor drew `markdown`, which reads it whole (or blocks are asked for).
  // Null: it couldn't be read by pieces, so has no places.
  let drawn = markdown;
  let last: PreviewParse | null | undefined = undefined;
  return {
    update: (next) =>
      editor.action((ctx) => {
        if (next === drawn) return;
        drawn = next;
        const view = ctx.get(editorViewCtx);
        const doc = readPreview(ctx, next, last, (parsed) => (last = parsed));
        if (!doc) return;
        const tr = replaceChanged(
          view.state.tr,
          view.state.doc.content,
          doc.content,
        );
        if (tr) view.dispatch(pastReadOnly(tr.setMeta("addToHistory", false)));
      }),
    blocks: () =>
      editor.action((ctx) => {
        if (last === undefined) {
          try {
            last = parseWhole(ctx, normalizeMathDelimiters(drawn));
          } catch {
            last = null;
          }
        }
        const view = ctx.get(editorViewCtx);
        const { doc } = view.state;
        if (!last || last.doc.childCount !== doc.childCount) return null;
        const { offsets, blocks, rows } = placesIn(last);
        const { elementOf } = blocksOf(view);
        return {
          offsets,
          element: (i: number) => {
            const block = blocks[i]!;
            const el =
              elementOf[block] ?? view.nodeDOM(topLevelStarts(doc)[block]!);
            if (!(el instanceof Element)) return null;
            // A placeholder of a table has no rows: no place for them.
            return rows[i] ? (el.querySelectorAll("tr")[rows[i]!] ?? null) : el;
          },
        };
      }),
    destroy: () => void editor.destroy(),
  };
}

/** `markdown` read into a document, by pieces where `last` allows, else
 *  whole; `keep` is handed what to read the next from. */
function readPreview(
  ctx: Ctx,
  markdown: string,
  last: PreviewParse | null | undefined,
  keep: (parsed: PreviewParse | null) => void,
) {
  const text = normalizeMathDelimiters(markdown);
  try {
    const parsed =
      (last && parseChange(ctx, last, text)) ?? parseWhole(ctx, text);
    keep(parsed);
    if (parsed) return parsed.doc;
  } catch {
    keep(null);
  }
  return parseMarkdownSource(ctx, markdown);
}

export interface PreviewHandle {
  update: (markdown: string) => void;
  /** Its places (preview-parse `placesIn`): where each was read from in
   *  the text (offsets) and the element showing it; null where it was
   *  read in a way that gives no places. */
  blocks: () => PreviewBlocks | null;
  destroy: () => void;
}

interface PreviewBlocks {
  offsets: readonly number[];
  element: (i: number) => Element | null;
}
