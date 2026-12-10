import "./block-types/built-in";
import { blockParts } from "./block-types/block-type";
import { createTypingPlugin } from "./typing/typing-plugin";
import { $remark } from "@milkdown/kit/utils";
import { remarkGFMPlugin } from "@milkdown/kit/preset/gfm";
import { remarkStringifyOptionsCtx, type Editor } from "@milkdown/kit/core";
import { createRemarkVerbatim, keepFor } from "./markdown/verbatim";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkCjkFriendlyGfmStrikethrough from "remark-cjk-friendly-gfm-strikethrough";
import {
  commonmarkWithoutMarks,
  gfmWithoutStrikethrough,
  headingInputRule,
  orderedListInputRule,
  ruleInputRule,
} from "./markdown/reduced-presets";
import {
  remarkFrontmatterPlugin,
  frontmatterSchema,
} from "./markdown/frontmatter-schema";
import { createGithubAlertPlugin } from "./markdown/github-alert-plugin";
import { inlineSyntaxPlugin } from "./markdown/inline-syntax-plugin";
import {
  headingIdPlugin,
  headingIdsOnParse,
} from "./markdown/heading-id-plugin";
import {
  createTocPlugin,
  remarkTocPlugin,
  tocSchema,
} from "./markdown/toc-plugin";
import { createHeadingFoldPlugin } from "./fold/heading-fold";
import {
  brToHardbreakPlugin,
  remarkTableCellBreaks,
} from "./markdown/br-hardbreak-plugin";
import {
  remarkHighlightPlugin,
  remarkScriptsPlugin,
  remarkStrikethroughTildesPlugin,
  remarkEmphasisUnderscoresPlugin,
  mdSpanSchema,
  mdSpanClipboardPlugin,
} from "./marks/md-span-schema";
import { createColorSwatchPlugin } from "./marks/color-swatch-plugin";
import { emojiShortcodePlugin } from "./emoji/emoji-shortcode-plugin";
import { formatShortcutPlugin } from "./keys/format-shortcut-plugin";
import { selectAllKeyPlugin } from "./keys/select-all";
import { devViewHandlePlugin } from "./dev-view-handle";
import { doubleClickWordPlugin } from "./marks/double-click-word";
import { mathBlockSourcePlugin } from "./math/math-block-source";
import {
  linkDefinitionSchema,
  remarkReferenceLinksPlugin,
} from "./markdown/reference-links";
import {
  remarkWikilinkPlugin,
  wikilinkInputRule,
  wikilinkSchema,
} from "./markdown/wikilink";
import { headingMarkerPlugin } from "./marks/heading-marker-plugin";
import { textLangPlugin } from "./text-lang";
import { cjkMarksPlugin } from "./cjk-marks-plugin";
import {
  remarkEmptyTaskItems,
  taskListClickPlugin,
} from "./markdown/task-list-plugin";
import { listTallLinePlugin } from "./markdown/list-tall-line-plugin";
import { keyboardCaretPlugin } from "./keyboard-caret-plugin";
import { anchorAfterEdits } from "./editor-scroll";
import { clickBelowEnd } from "./click-below-end";
import { wikilinkRevealPlugin } from "./markdown/wikilink-reveal";
import { codeRevealPlugin } from "./marks/code-reveal";
import { spanRevealPlugin } from "./marks/span-reveal";
import { mdCodeSpanSchema } from "./marks/md-code-span-schema";
import { linkSchema, remarkLinkSourcePlugin } from "./markdown/link-source";
import {
  obsidianEmbedInputRule,
  obsidianEmbedSchema,
  remarkObsidianEmbedPlugin,
} from "./images/obsidian-embed";
import { createEmbedsPlugin } from "./embeds/embeds-plugin";
import { createMissingLinksPlugin } from "./markdown/missing-links";
import { resolveStrings } from "../platform/i18n/strings";
import type { CoreEnv } from "./editor-core-env";
import { singleTildeCtx } from "./opened-from";
import { createLineBreaksPlugin } from "./markdown/line-breaks-plugin";

/**
 * The Markdown the editor reads and draws, in load order: CommonMark and
 * GFM, front matter, raw HTML, links and embeds, inline marks, maths,
 * tasks, code, tables and diagrams.
 */
export function withEditorSyntax(editor: Editor, env: CoreEnv): Editor {
  const { settings, docPath, editing } = env;
  const singleTilde = settings.current.singleTilde;
  const tildes = { singleTilde: singleTilde === "strikethrough" };
  return (
    editor
      // Commonmark/GFM with bold/italic/strike marks stripped: those are nodes.
      .use(commonmarkWithoutMarks)
      .use(editing(headingInputRule))
      .use(editing(ruleInputRule))
      .use(editing(orderedListInputRule))
      .use(headingIdsOnParse)
      .use(headingIdPlugin)
      // `[TOC]`: its Enter ahead of the block keys.
      .use(remarkTocPlugin)
      .use(tocSchema)
      .use(
        createTocPlugin(() => {
          const t = resolveStrings(settings.current.language);
          return { label: t.tocLabel, empty: t.tocEmpty };
        }),
      )
      .use(createHeadingFoldPlugin(() => docPath.current))
      // The blocks' own keys (block-types/), ahead of gfm's table keys.
      .use(blockParts("keys", env))
      .use(editing(clickBelowEnd))
      .use(gfmWithoutStrikethrough)

      // Before anything else can misread its "---" lines as setext headings.
      .use(remarkFrontmatterPlugin)
      .use(frontmatterSchema)

      // A document type's own syntax (MDX's imports, {expressions}, JSX),
      // read as raw source before anything else takes its text apart.
      .use(createRemarkVerbatim(keepFor(docPath.current)))
      // The registered kinds of block (block-types/): the Markdown each
      // is, and its node. A table, a formula, a picture, HTML and what a
      // plugin draws are here, none by name.
      .use(blockParts("reads", env))
      .use(brToHardbreakPlugin)
      .use(
        createLineBreaksPlugin({
          setting: () => settings.current.singleNewline,
          docPath: () => docPath.current,
        }),
      )
      .use(remarkTableCellBreaks)

      .use(remarkReferenceLinksPlugin)
      .use(linkDefinitionSchema)
      .use(remarkLinkSourcePlugin)
      .use(linkSchema)

      .use(remarkObsidianEmbedPlugin)
      .use(obsidianEmbedSchema)
      .use(editing(obsidianEmbedInputRule))
      .use(remarkWikilinkPlugin)
      .use(wikilinkSchema)
      .use(editing(wikilinkInputRule))
      .use(wikilinkRevealPlugin)
      .use(codeRevealPlugin)
      .use(spanRevealPlugin)
      .use(createMissingLinksPlugin(() => docPath.current))
      .use(
        createEmbedsPlugin(
          () => docPath.current,
          () => settings.current,
        ),
      )

      .use(
        createGithubAlertPlugin((type) => {
          const t = resolveStrings(settings.current.language);
          return {
            NOTE: t.alertNote,
            TIP: t.alertTip,
            IMPORTANT: t.alertImportant,
            WARNING: t.alertWarning,
            CAUTION: t.alertCaution,
          }[type];
        }),
      )

      .use(inlineSyntaxPlugin)

      // CommonMark's flanking rules reject "**" next to CJK punctuation, which
      // would break reopening bold made here. Parse side only.
      .use($remark("remark-cjk-friendly", () => remarkCjkFriendly))
      // `~text~` reads as the setting says, fixed for this editor's life:
      // a change remounts the documents (DocumentViews). `~~text~~` always
      // strikes out.
      .use(singleTildeCtx)
      .config((ctx) => {
        // `update`: markdown-output sets the table options there too.
        ctx.update(remarkGFMPlugin.options.key, (options) => ({
          ...options,
          ...tildes,
        }));
        ctx.update(remarkStringifyOptionsCtx, (options) => ({
          ...options,
          singleTilde,
        }));
        ctx.set(singleTildeCtx.key, singleTilde);
      })
      .use(
        $remark(
          "remark-cjk-friendly-gfm-strikethrough",
          () => remarkCjkFriendlyGfmStrikethrough,
          tildes,
        ),
      )

      // Bold/italic/strikethrough/highlight/sub- and superscript/inline code as nodes with
      // synthesized, Typora-style delimiters.
      .use(remarkHighlightPlugin)
      .use(remarkScriptsPlugin(singleTilde))
      .use(remarkStrikethroughTildesPlugin)
      .use(remarkEmphasisUnderscoresPlugin)
      .use(mdSpanSchema)
      .use(mdCodeSpanSchema)
      .use(mdSpanClipboardPlugin)
      // What a typed key makes of the text: marks, brackets, formulas and
      // task boxes, one table (typing/typing-rules.ts).
      .use(createTypingPlugin("inline", env.typing))
      .use(editing(formatShortcutPlugin))
      .use(editing(selectAllKeyPlugin))
      .use(editing(devViewHandlePlugin))
      .use(editing(doubleClickWordPlugin))
      .use(editing(mathBlockSourcePlugin))
      .use(
        createColorSwatchPlugin({
          mode: () => settings.current.colorSwatches,
        }),
      )

      .use(emojiShortcodePlugin)

      .use(headingMarkerPlugin)
      .use(textLangPlugin)
      .use(cjkMarksPlugin)
      .use(remarkEmptyTaskItems)
      .use(taskListClickPlugin)
      .use(listTallLinePlugin)
      .use(keyboardCaretPlugin)
      .use(anchorAfterEdits)
      // How each registered kind of block is drawn.
      .use(blockParts("draws", env))
  );
}
