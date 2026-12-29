import { fill } from "../../platform/i18n/fill";
import { layerRoot } from "../../ui/tokens/layers";
import { tabElement } from "../../ui/layout/tab-element";
import { escapeHtml } from "../../platform/utils/html";
import { showConfirm, showMessage } from "../../ui/controls/app-dialog";
import type { Strings } from "../../platform/i18n/strings";
import { basename, dirname } from "../../platform/utils/path";
import { tabTitle, type DocTab } from "../../editor/document/doc-tabs";
import { exportDoc, fs } from "../../platform/ipc";
import { isMacPlatform, isWindowsPlatform } from "../../platform/os";
import {
  canExportPdf,
  canExportWithPandoc,
  isIOSApp,
} from "../../platform/capabilities";
import { nativeFiles } from "../../platform/native-files";
import { toPandocMarkdown } from "./pandoc-markdown";
import { numberedHeadings } from "./pandoc-headings";
import { pandocOptions, type PandocSettings } from "./pandoc-options";
import {
  folderLineBreaks,
  showsLineBreaks,
} from "../../editor/markdown/line-breaks-plugin";
import { noteLinkSources, resolveNoteLinks } from "./note-links";
import { drawPending, preparePage } from "./export-page";
import { diagramsToImages, drawnBlocksToImages } from "./diagram-images";
import { drawnPicturesByLanguage } from "./drawn-blocks";
import { appearanceIsDark } from "../../ui/tokens/appearance";
import type { DiagramEngine } from "../../platform/prefs/SettingsContext";
import { paginateHtml } from "./paginate";
import {
  DEFAULT_PDF_LAYOUT,
  marginPx,
  pageGeometry,
  pdfSheet,
  type PageGeometry,
  type PdfLayout,
} from "./pdf-page";
import { buildStandaloneHtml, type ExportImages } from "./standalone-html";
import { nextFrame } from "../../platform/utils/next-frame";
import { explainError } from "../../platform/utils/error-explain";
import { pandocFormat } from "../../ui/registry/export-formats";
// File > Export: HTML serializes the live editor DOM, PDF prints a themed
// render, everything else converts through a user-installed pandoc.

function exportBaseName(tab: DocTab, t: Strings): string {
  return tab.path
    ? basename(tab.path).replace(/\.[^.]+$/, "")
    : tabTitle(tab, t);
}

// Standalone HTML (HTML and PDF export): the live editor DOM with every
// stylesheet inlined and the app root's theme attributes mirrored.

const isMac = isMacPlatform();
/** The PDF drawn by WebKit's createPDF, on the page's own colour. */
const webKitPdf = isMac || isIOSApp;

// Content too wide for a page wraps or shrinks instead of being clipped. A
// page can't scroll, so display math breaks like inline math, and a diagram
// drawn wider than the column shrinks to it, its height with it.
const EXPORT_FIT_CSS =
  ".milkdown table { width: 100%; } " +
  ".mermaid-preview { overflow: visible; } " +
  ".mermaid-preview > svg { min-width: 0; height: auto; } " +
  ".math-block-rendered, .katex-display { overflow: visible; } " +
  ".katex-display > .katex { white-space: normal; } " +
  ".milkdown a, .milkdown p, .milkdown li, .milkdown td, .milkdown th { overflow-wrap: anywhere; } ";

// Theme + page CSS for the offscreen PDF render. `whitePage` prints on white
// (with the theme's light form). With a known page geometry the sheet margin
// is zero so the page colour bleeds to the edges, and paginate.ts lays margins
// out. `textSize` (px), when set, is the document's text size on paper.
export function pdfLayoutCss(
  page: PageGeometry | null,
  whitePage = false,
  layout: PdfLayout = DEFAULT_PDF_LAYOUT,
  textSize: number | null = null,
): string {
  const side = marginPx(layout);
  const background = whitePage ? "#fff" : "var(--doc-bg, var(--ui-bg))";
  return (
    ":root { -webkit-print-color-adjust: exact; print-color-adjust: exact; } " +
    // Whatever paints with the page colour (sticky bars, cut-outs) matches.
    (whitePage ? ":root { --doc-bg: #fff !important; } " : "") +
    // A theme's own size on the document's blocks gives way too.
    (textSize
      ? `:root, :root .milkdown, :root #write { --doc-font-size: ${textSize}px !important; } `
      : "") +
    // Only `auto` leaves Linux margins to the GTK page setup: given a CSS
    // margin, WebKitGTK cut pages taller and lost each page's last lines.
    `@page { margin: ${page ? "0" : "auto"}; } ` +
    `html, body { margin: 0; background: ${background}; } ` +
    ".app-shell, .main-pane, .editor-scroll { height: auto; overflow: visible; background: transparent; } " +
    `.editor-content, .editor-content.typewriter-active { max-width: none; padding: ${page ? page.margin : 0}px ${side}px 0; } ` +
    (page
      ? ""
      : "pre, blockquote, table, img, .math-block-wrapper, .mermaid-preview, .md-alert { break-inside: avoid; } " +
        // WebKitGTK's print-to-file ignores break-inside and cut display
        // formulas at the seam; it never splits an inline-block.
        ".math-block-wrapper, .mermaid-preview { display: inline-block; width: 100%; } ") +
    EXPORT_FIT_CSS
  );
}

/** The sheet this platform's native renderer lays out, if known. */
function platformPage(layout: PdfLayout): PageGeometry | null {
  if (webKitPdf) return pageGeometry(layout, "mac");
  if (isWindowsPlatform()) return pageGeometry(layout, "windows");
  return null;
}

export const HTML_LAYOUT_CSS =
  ".app-shell, .main-pane, .editor-scroll { height: auto; overflow: visible; } " +
  ".editor-content { padding: 2rem 1.5rem; } " +
  EXPORT_FIT_CSS;

function showPdfOverlay(t: Strings): HTMLElement {
  const el = document.createElement("div");
  el.className = "tx-backdrop pdf-export-overlay";
  el.innerHTML = `<div class="pdf-export-card"><div class="tx-progress ring is-indeterminate pdf-export-spinner" aria-hidden="true"></div><div class="pdf-export-text">${escapeHtml(t.pdfPreparing)}</div></div>`;
  layerRoot("modal").appendChild(el);
  return el;
}

// File > Export as PDF. Needs the WYSIWYG view; unsaved edits included.
export async function exportPdf(
  tab: DocTab,
  t: Strings,
  {
    pageNumbers = false,
    lightColors = false,
    layout = DEFAULT_PDF_LAYOUT,
  }: { pageNumbers?: boolean; lightColors?: boolean; layout?: PdfLayout } = {},
): Promise<void> {
  if (!canExportPdf) return;
  const editor = await drawnEditor(tab, t);
  if (!editor) return;
  await runExport(
    tab,
    t,
    ["pdf", "PDF"],
    async (picked, base) => {
      const overlay = showPdfOverlay(t);
      try {
        await nextFrame();
        // WebKit keeps the theme's page colour unless asked for light colours.
        const whitePage = !webKitPdf || lightColors;
        const style = getComputedStyle(editor);
        const finished = await preparePage(editor, tab, {
          format: "pdf",
          // The page renders from the document's folder; a link's href too.
          from: tab.path ?? picked,
          images: "inline",
          drawn: whitePage || !appearanceIsDark() ? "light" : "dark",
          settle: true,
          light:
            whitePage && appearanceIsDark()
              ? { width: editor.clientWidth - 40, font: style.fontFamily }
              : undefined,
        });
        const page = platformPage(layout);
        // The document's text size as drawn, scaled: a theme's own included.
        const drawnSize = parseFloat(style.fontSize) || 16;
        const textSize =
          layout.textScale === 1
            ? null
            : Math.round(drawnSize * layout.textScale * 10) / 10;
        const standalone = buildStandaloneHtml(
          base,
          finished.html,
          pdfLayoutCss(page, whitePage, layout, textSize) + finished.css,
          whitePage,
        );
        const html = page ? await paginateHtml(standalone, page) : standalone;
        await exportDoc.exportPdfNative({
          html,
          // Resolves relative image srcs (assets/...) against the document folder.
          baseDir: tab.path ? dirname(tab.path) : null,
          outputPath: picked,
          pageNumbers,
          sheet: pdfSheet(layout),
        });
      } finally {
        // Off before any message: the overlay sits above the app's dialogs.
        overlay.remove();
      }
    },
    (err) => `${t.pdfFailed} ${explainError(err, t)}`,
  );
}

/** The editor of the document being exported: its own, whatever tab is in
 *  front (an AI or Settings tab may be). */
function editorOf(tab: DocTab): Element | null {
  return tabElement(tab.id)?.querySelector(".milkdown") ?? null;
}

/** The editor an HTML or PDF export copies; without one (source mode),
 *  says so. */
export async function drawnEditor(
  tab: DocTab,
  t: Strings,
): Promise<Element | null> {
  const editor = editorOf(tab);
  if (!editor)
    await showMessage(t.exportNeedsWysiwyg, { title: t.exportFailedTitle });
  return editor;
}

/** An export's steps: the save dialog, `write` to the file picked, the
 *  file shown in its folder - or what went wrong, said. */
export async function runExport(
  tab: DocTab,
  t: Strings,
  [ext, kind]: [ext: string, kind: string],
  write: (picked: string, base: string) => Promise<void>,
  failed: (err: unknown) => string = (err) => explainError(err, t),
): Promise<void> {
  const base = exportBaseName(tab, t);
  // iOS: written aside, then the share sheet saves or sends it.
  const share = isIOSApp && ext === "pdf";
  const picked = share
    ? await nativeFiles.scratchPath(`${base}.${ext}`)
    : await exportDoc.exportSaveDialog(`${base}.${ext}`, kind, ext);
  if (!picked) return;
  try {
    await write(picked, base);
    if (share) await nativeFiles.share(picked);
    else void exportDoc.revealInDir(picked);
  } catch (err) {
    await showMessage(failed(err), {
      title: t.exportFailedTitle,
      tone: "error",
    });
  }
}

// Saved next to the document, relative image paths are kept as-is, like
// Typora; anywhere else the pictures go inside the page.
export async function exportHtml(tab: DocTab, t: Strings): Promise<void> {
  const editor = await drawnEditor(tab, t);
  if (!editor) return;
  await runExport(tab, t, ["html", "HTML"], async (picked, base) => {
    const besideDocument = !!tab.path && dirname(tab.path) === dirname(picked);
    const html = await htmlPage(editor, tab, picked, base, {
      images: besideDocument ? "document" : "inline",
      drawn: appearanceIsDark() ? "dark" : "light",
    });
    await fs.writeTextFile(picked, html);
  });
}

/** The document as one standalone HTML page, read from `picked`. */
export async function htmlPage(
  editor: Element,
  tab: DocTab,
  picked: string,
  base: string,
  look: { images: ExportImages; drawn: "light" | "dark" },
): Promise<string> {
  const finished = await preparePage(editor, tab, {
    format: "html",
    from: picked,
    settle: false,
    ...look,
  });
  return buildStandaloneHtml(
    base,
    finished.html,
    HTML_LAYOUT_CSS + finished.css,
  );
}

// The drawn blocks' pictures in the document's editor, for a pandoc export.
async function drawnPictures(
  tab: DocTab,
): Promise<Map<string, (string | null)[]>> {
  const editor = editorOf(tab);
  if (!editor) return new Map();
  const release = await drawPending(editor);
  try {
    return await drawnPicturesByLanguage(editor, "light");
  } finally {
    release();
  }
}

// The menu's place a failed Pandoc export points to.
function pandocErrorText(err: unknown, t: Strings): string {
  const where = fill(t.pandocErrorSettings, {
    page: t.navEditing,
    group: t.menuExport,
  });
  return `${t.exportFailed} ${explainError(err, t)}\n\n${where}`;
}

export async function exportViaPandoc(
  tab: DocTab,
  format: string,
  t: Strings,
  diagramEngine: DiagramEngine,
  settings: PandocSettings,
): Promise<void> {
  const info = pandocFormat(format);
  if (!info || !canExportWithPandoc) return;
  const pandoc = await exportDoc.detectPandoc();
  if (!pandoc) {
    // Guide the user to install pandoc rather than bundle the GPL binary.
    const goInstall = await showConfirm(t.pandocMissingMessage, {
      title: t.pandocMissingTitle,
      okLabel: t.pandocMissingDownload,
      cancelLabel: t.cancel,
    });
    if (goInstall) void exportDoc.openPandocInstallPage();
    return;
  }
  await runExport(
    tab,
    t,
    [info.ext, info.name],
    async (picked, base) => {
      const breaks = showsLineBreaks(
        await folderLineBreaks(tab.path),
        settings.singleNewline,
      );
      const options = pandocOptions(settings, format, breaks);
      // tab.content, not the file on disk - unsaved edits export too.
      const source = options.numberSections
        ? numberedHeadings(tab.content)
        : tab.content;
      const text = toPandocMarkdown(source, {
        singleTilde: settings.singleTilde,
        alertLabels: {
          NOTE: t.alertNote,
          TIP: t.alertTip,
          IMPORTANT: t.alertImportant,
          WARNING: t.alertWarning,
          CAUTION: t.alertCaution,
        },
        noteLinks: await resolveNoteLinks(
          noteLinkSources(source),
          tab.path,
          picked,
        ),
        citations: !!options.bibliography,
      });
      await exportDoc.exportViaPandoc({
        pandocPath: pandoc,
        markdown: info.embedsImages
          ? await drawnBlocksToImages(
              await diagramsToImages(text, diagramEngine),
              await drawnPictures(tab),
            )
          : text,
        outputPath: picked,
        format,
        resourceDir: tab.path ? dirname(tab.path) : null,
        title: base,
        referenceDoc:
          format === "docx" && settings.docxReferenceDoc
            ? settings.docxReferenceDoc
            : null,
        options,
      });
    },
    (err) => pandocErrorText(err, t),
  );
}
