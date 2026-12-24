import { resolveStrings } from "../../platform/i18n/strings";
import { createCodeBlockView } from "../code/code-block-language-view";
import { createCodeLineNumbersPlugin } from "../code/code-line-numbers-plugin";
import { syntaxHighlightPlugin } from "../code/syntax-highlight-plugin";
import { htmlAlignPlugin } from "../html/html-align";
import { createRawHtmlPreviewPlugin } from "../html/raw-html-preview-plugin";
import { rawHtmlSchema } from "../html/raw-html-schema";
import { remarkHtmlImages } from "../images/image-html";
import { tableEdgeArrowPlugin } from "../markdown/escape-trailing-block-plugin";
import { unalignedTableCells } from "../markdown/reduced-presets";
import { createMathPreviewPlugin } from "../math/math-preview-plugin";
import { mathNormalizePlugin } from "../math/math-normalize";
import {
  mathBlockSchema,
  mathInlineInputRule,
  mathInlineSchema,
  remarkMathPlugin,
} from "../math/math-schema";
import { createMermaidPreviewPlugin } from "../mermaid-plugin";
import { tableCaretPlugin } from "../tables/table-caret";
import { tableGrowth } from "../tables/table-growth";
import {
  createTableView,
  tableColumnFreeze,
  tableColumnResizing,
} from "../tables/table-hover-view";
import { tableKeys, tableRowPaste } from "../tables/table-keys";
import { tableWidthsKept, tableWidthsOnOpen } from "../tables/table-widths";
import { registerBlockType } from "./block-type";

// The editor's own kinds of block, each one registration (block-type.ts),
// in the order their parts load. Code and tables are CommonMark's and GFM's
// nodes: their registrations say how they are drawn and what their keys do.

registerBlockType({
  name: "html",
  // Raw HTML parses to real text so it stays editable; common tags render
  // while the cursor is elsewhere.
  node: () => [rawHtmlSchema],
  draws: ({ docPath }) => [
    createRawHtmlPreviewPlugin({ docPath: () => docPath.current }),
    htmlAlignPlugin,
  ],
});

registerBlockType({
  name: "picture",
  markdown: () => [remarkHtmlImages],
  takes: ({ images }) => [images],
});

registerBlockType({
  name: "formula",
  markdown: () => [remarkMathPlugin],
  node: () => [mathInlineSchema, mathBlockSchema],
  keys: ({ editing }) => [
    editing(mathInlineInputRule),
    editing(mathNormalizePlugin),
  ],
  draws: ({ settings }) => [
    createMathPreviewPlugin({ enabled: () => settings.current.enableMath }),
  ],
});

registerBlockType({
  name: "code",
  draws: ({ settings }) => [
    syntaxHighlightPlugin,
    createCodeBlockView(() => {
      const t = resolveStrings(settings.current.language);
      return {
        copy: t.codeBlockCopy,
        copied: t.codeBlockCopied,
        selectAll: t.selectAll,
        language: t.codeBlockLanguage,
        languageSearch: t.codeBlockLanguageSearch,
      };
    }),
    createCodeLineNumbersPlugin({
      enabled: () => settings.current.codeLineNumbers,
    }),
  ],
});

registerBlockType({
  name: "table",
  node: () => [unalignedTableCells],
  // Ahead of gfm's table keys.
  keys: ({ editing }) => [
    editing(tableEdgeArrowPlugin),
    editing([tableKeys, tableRowPaste]),
  ],
  draws: ({ settings, docPath, editing }) => [
    editing(
      [
        tableWidthsOnOpen(() => docPath.current),
        tableWidthsKept(() => docPath.current),
      ].flat(),
    ),
    createTableView(() => resolveStrings(settings.current.language)),
    tableCaretPlugin,
    editing(tableGrowth),
    // Before the resize plugin: its press holds every column first.
    editing(tableColumnFreeze),
    editing(tableColumnResizing),
  ],
});

registerBlockType({
  name: "diagram",
  draws: ({ settings, docPath }) => [
    createMermaidPreviewPlugin({
      enabled: () => settings.current.enableMermaid,
      engine: () => settings.current.diagramEngine,
      path: () => docPath.current,
    }),
  ],
});
