import type { DocTab } from "../../editor/document/doc-tabs";
import { katexLoaded, loadKatex } from "../../editor/math/katex-loader";
import { drawEverything } from "../../editor/lazy/draw-when-visible";
import { resolveNoteLinks } from "./note-links";
import { lightDiagrams } from "./diagram-images";
import { markDrawnPictures } from "./drawn-blocks";
import { finishExportPage } from "./export-step";
import { nextFrame } from "../../platform/utils/next-frame";
import {
  WIKILINK_SELECTOR,
  cloneEditorContent,
  inlineImages,
  pageRelativeImages,
  linkRenderer,
  type ExportImages,
} from "./standalone-html";

/**
 * The page an HTML or PDF export writes: the editor's document as drawn,
 * copied with its links resolved and its pictures in place, then through
 * the plugins' export step. The two exports differ only in the options.
 */

// Draws everything still pending first, since the export copies the page as
// it is: formulas waiting for KaTeX, and blocks waiting to come on screen.
// They stay drawn until the returned release.
export async function drawPending(editor: Element): Promise<() => void> {
  if (
    !katexLoaded() &&
    editor.querySelector('[data-type="math_inline"], [data-type="math_block"]')
  ) {
    try {
      await loadKatex();
      await nextFrame();
    } catch {
      // Exported as source rather than not at all.
    }
  }
  return drawEverything(editor);
}

// Lets web fonts and images settle before serializing.
async function settleRender(editor: Element): Promise<void> {
  try {
    await document.fonts.ready;
  } catch {
    // Font loading API unavailable or rejected - continue with what's loaded.
  }
  const images = Array.from(editor.querySelectorAll("img"));
  await Promise.all(
    images.map((img) =>
      img.complete && img.naturalWidth > 0
        ? Promise.resolve()
        : img.decode().catch(() => undefined),
    ),
  );
  await nextFrame();
}

/** Where the editor's wikilinks lead, for a page saved as `from`. */
function pageNoteLinks(editor: Element, tab: DocTab, from: string) {
  const sources = [...editor.querySelectorAll(WIKILINK_SELECTOR)].map(
    (el) => el.textContent ?? "",
  );
  return resolveNoteLinks(sources, tab.path, from);
}

/** The document in `editor` as an export's page (and its added CSS). */
export async function preparePage(
  editor: Element,
  tab: DocTab,
  options: {
    format: "html" | "pdf";
    /** Where the page is read from: its links lead from there. */
    from: string;
    images: ExportImages;
    /** The theme drawn pictures (diagrams, charts) are copied in. */
    drawn: "light" | "dark";
    /** Fonts and pictures settled first (a printed page), not only drawn. */
    settle: boolean;
    /** A white page under a dark theme: diagrams redrawn light, at this
     *  width and font. */
    light?: { width: number; font: string };
  },
): Promise<{ html: string; css: string }> {
  const release = await drawPending(editor);
  let copy: string;
  try {
    if (options.settle) await settleRender(editor);
    const renderLink = await linkRenderer(editor);
    const noteLinks = await pageNoteLinks(editor, tab, options.from);
    const unmark = await markDrawnPictures(editor, options.drawn);
    try {
      copy = cloneEditorContent(editor, options.images, renderLink, noteLinks);
    } finally {
      unmark();
    }
  } finally {
    release();
  }
  let html =
    options.images === "inline"
      ? await inlineImages(copy, tab.path)
      : await pageRelativeImages(copy, tab.path, options.from);
  if (options.light)
    html = await lightDiagrams(html, options.light.width, options.light.font);
  const finished = await finishExportPage({
    format: options.format,
    path: tab.path,
    html,
  });
  return { ...finished, css: (await mathFonts(html)) + finished.css };
}

/** KaTeX's faces carried inside the page, for one with formulas: the app's
 *  own stylesheet names them by addresses only the app can open, so a
 *  saved page drew its formulas in whatever font was at hand. */
async function mathFonts(html: string): Promise<string> {
  if (!html.includes('class="katex')) return "";
  try {
    const { katexInlineCss } =
      await import("../../editor/math/katex-inline-css");
    return await katexInlineCss();
  } catch {
    return "";
  }
}
