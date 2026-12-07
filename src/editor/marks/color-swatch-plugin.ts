import { configChanged } from "../config-channel";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { $prose } from "@milkdown/kit/utils";
import { codeText } from "./code-source";
import { wordsIn } from "./span-source";
import {
  settledApply,
  settledFlush,
  settledInit,
  type BlockDecorator,
  type Settled,
} from "../settled-decorations";
import type { ColorSwatchMode } from "../../platform/prefs/SettingsContext";
import { commentRanges } from "../code/code-comments";
import { colorOfCode, findColorCodes, OPAQUE } from "./color-codes";
import {
  COLOR_SWATCH_CLASS,
  COLOR_SWATCH_TEXT_CLASS,
} from "./color-swatch-classes";

interface SwatchState extends Settled {
  mode: ColorSwatchMode;
}

const key = new PluginKey<SwatchState>("color-swatch");

/** A block whose text can hold colour codes: a code block, or one that
 *  isn't code at all. */
const isSwatchBlock = (node: ProseNode) =>
  node.isTextblock && (!node.type.spec.code || node.type.name === "code_block");

function codeSwatch(color: string, pos: number): Decoration {
  // Inside the span, before its text, where no native caret move has to step
  // over it: before the span, WebKit stalled on the uneditable element.
  return Decoration.widget(
    pos + 1,
    () => {
      const el = document.createElement("span");
      el.className = COLOR_SWATCH_CLASS;
      el.contentEditable = "false";
      el.setAttribute("aria-hidden", "true");
      el.style.setProperty("--color-swatch", color);
      return el;
    },
    { side: -1, key: `swatch:${color}`, ignoreSelection: true },
  );
}

// One character, which no other decoration can split into pieces that each
// draw a swatch.
const textSwatch = (from: number, color: string) =>
  Decoration.inline(
    from,
    from + 1,
    { class: COLOR_SWATCH_TEXT_CLASS, style: `--color-swatch: ${color}` },
    { color },
  );

/** A stretch of the block's own text: at `pos` in the document, at
 *  `start` in the string findColorCodes reads. */
interface Run {
  start: number;
  pos: number;
  length: number;
}

/**
 * A block's swatches: a code block's literals outside its comments, and
 * inline code that is one colour. With "everywhere", also codes in the
 * block's own text, read as one string across bold or italic so neighbours
 * are judged truly; a link is never matched.
 */
function swatches(
  mode: ColorSwatchMode,
  block: ProseNode,
  blockPos: number,
): Decoration[] {
  if (block.type.name === "code_block") {
    // Not in comments, where `see #234` is an issue, not a grey.
    const comments = commentRanges(
      block.textContent,
      block.attrs.language as string | null,
    );
    return findColorCodes(block.textContent, true)
      .filter(({ from }) => !comments.some(([a, b]) => a <= from && from < b))
      .map((code) => textSwatch(blockPos + 1 + code.from, code.color));
  }
  const decorations: Decoration[] = [];
  const runs: Run[] = [];
  let text = "";
  const read = (parent: ProseNode, contentPos: number) =>
    parent.forEach((child, offset) => {
      const pos = contentPos + offset;
      if (child.isText) {
        const [from, to] = wordsIn(parent, child);
        runs.push({ start: text.length, pos: pos + from, length: to - from });
        text += child.text!.slice(from, to);
      } else if (child.type.name === "md_span") {
        read(child, pos + 1);
      } else {
        if (child.type.name === "md_code_span") {
          const color = colorOfCode(codeText(child));
          if (color) decorations.push(codeSwatch(color, pos));
        }
        text += child.type.name === "hardbreak" ? "\n" : OPAQUE;
      }
    });
  read(block, blockPos + 1);
  if (mode !== "everywhere") return decorations;
  for (const code of findColorCodes(text)) {
    const run = runs.find(
      (r) => r.start <= code.from && code.to <= r.start + r.length,
    );
    if (run)
      decorations.push(textSwatch(run.pos + code.from - run.start, code.color));
  }
  return decorations;
}

const swatchBlocks = (mode: ColorSwatchMode): BlockDecorator => ({
  match: isSwatchBlock,
  decorate: (node, pos) => swatches(mode, node, pos),
});

function build(doc: ProseNode, mode: ColorSwatchMode): SwatchState {
  return mode === "off"
    ? { mode, set: DecorationSet.empty, pending: [] }
    : { mode, ...settledInit(doc, swatchBlocks(mode)) };
}

/** The plugin itself, for tests; the editor uses createColorSwatchPlugin. */
export function colorSwatchPlugin(mode: () => ColorSwatchMode): Plugin {
  return new Plugin<SwatchState>({
    key,
    state: {
      init: (_config, state) => build(state.doc, mode()),
      apply(tr, prev, _oldState, state) {
        if (configChanged(tr, "colorSwatches")) {
          const now = mode();
          if (now !== prev.mode) return build(state.doc, now);
        }
        if (prev.mode === "off") return prev;
        return settledApply(prev, tr, swatchBlocks(prev.mode));
      },
    },
    props: {
      decorations: (state) => key.getState(state)?.set,
      handleDOMEvents: { compositionend: settledFlush(key) },
    },
  });
}

/**
 * A small square of the colour before a colour code: "In code only" in
 * inline code and code blocks, "Everywhere" in text too. Decorations only,
 * never saved, copied or exported.
 */
export function createColorSwatchPlugin(options: {
  mode: () => ColorSwatchMode;
}) {
  return $prose(() => colorSwatchPlugin(options.mode));
}
