import { $prose } from "@milkdown/kit/utils";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, type DecorationSet } from "@milkdown/kit/prose/view";
import { createParser } from "prosemirror-highlight/refractor";
import { refractor } from "refractor";
import { afterComposition } from "../../platform/utils/ime";
import {
  changedRanges,
  decorateAll,
  redrawBlocks,
  touchedBlocks,
} from "../changed-ranges";
import { TOKEN_TYPES, tokenizeBlock } from "./code-grammar";
import {
  addedLanguage,
  addedLanguagesVersion,
  onAddedLanguages,
} from "./code-languages";

// The default export bundles the ~40 most common languages, not the full
// ~300-language build.
const highlight = createParser(refractor);

const isCodeBlock = (node: ProseNode) => node.type.name === "code_block";

// A language a plugin adds, coloured with the classes refractor's tokens
// carry, so the stylesheet and themes colour both alike.
function addedTokens(node: ProseNode, pos: number, language: string) {
  const added = addedLanguage(language);
  const grammar = added?.now();
  if (!added || !grammar) return [];
  const found = tokenizeBlock(grammar, node.textContent);
  if (!found) {
    added.drop();
    return [];
  }
  return found.map((t) =>
    Decoration.inline(pos + 1 + t.from, pos + 1 + t.to, {
      class: `token ${TOKEN_TYPES[t.type].prism}`,
    }),
  );
}

// A fence without a language, or in one neither refractor nor a plugin
// knows (mermaid, a typo, an exotic one), stays plain: passed through,
// refractor throws. Textus's own languages win over a plugin's.
function tokens(node: ProseNode, pos: number): Decoration[] {
  const language = node.attrs.language as string | null;
  if (!language) return [];
  if (!refractor.registered(language)) return addedTokens(node, pos, language);
  return highlight({
    content: node.textContent,
    language,
    pos,
    size: node.nodeSize,
  }) as Decoration[];
}

interface Highlights {
  set: DecorationSet;
  /** addedLanguagesVersion() when the blocks were last all coloured. */
  version: number;
  /** Where long blocks edited since they were coloured start: their colours
   *  only moved with the text until the writer pauses. */
  pending: number[];
}

/** A block this long (characters) is coloured again only after a pause in
 *  typing: refractor reads it whole, which takes 20-40 ms for 85 KB. */
export const LONG_BLOCK = 20_000;
/** The pause, in ms. */
export const COLOUR_AFTER = 400;

const all = (doc: ProseNode): Highlights => ({
  version: addedLanguagesVersion(),
  set: decorateAll(doc, isCodeBlock, tokens),
  pending: [],
});

/** Whether `doc` has a block refractor leaves to the added languages:
 *  only then can one coming or going change its colours. */
function hasAddedLanguageBlock(doc: ProseNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (found) return false;
    if (!isCodeBlock(node)) return true;
    const language = node.attrs.language as string | null;
    found = !!language && !refractor.registered(language);
    return false;
  });
  return found;
}

const key = new PluginKey<Highlights>("syntax-highlight");
const LATER = "pending";

const isLong = (node: ProseNode | null | undefined) =>
  !!node && isCodeBlock(node) && node.content.size > LONG_BLOCK;

/** `prev` after an edit: short blocks it touched coloured again now, long
 *  ones left to the pause, their tokens mapped with the text. Under an
 *  input method's composition every block waits for it to settle: a token
 *  redrawn there splits the text node the preedit is in (settled-decorations.ts). */
function edited(prev: Highlights, tr: Transaction): Highlights {
  const doc = tr.doc;
  const composing = !!tr.getMeta("composition");
  const mapped = prev.pending.map((pos) => tr.mapping.map(pos));
  const now: [number, number][] = [];
  for (const [from, to] of touchedBlocks(doc, changedRanges(tr), isCodeBlock))
    if (composing || isLong(doc.nodeAt(from))) mapped.push(from);
    else now.push([from, to]);
  const pending = [...new Set(mapped)].filter((pos) => {
    const node = doc.nodeAt(pos);
    return !!node && isCodeBlock(node);
  });
  return {
    ...prev,
    set: redrawBlocks(
      prev.set.map(tr.mapping, doc),
      doc,
      now,
      isCodeBlock,
      tokens,
    ),
    pending,
  };
}

/** `prev` with the long blocks waiting coloured again. */
function caughtUp(prev: Highlights, doc: ProseNode): Highlights {
  const blocks = prev.pending.map((pos): [number, number] => [
    pos,
    pos + doc.nodeAt(pos)!.nodeSize,
  ]);
  return {
    ...prev,
    set: redrawBlocks(prev.set, doc, blocks, isCodeBlock, tokens),
    pending: [],
  };
}

/** The plugin itself, for tests; the editor uses syntaxHighlightPlugin.
 *  Not prosemirror-highlight's own plugin, which retokenized every block on
 *  every edit; only touched blocks are redone here. */
export function highlightPlugin(): Plugin<Highlights> {
  return new Plugin<Highlights>({
    key,
    state: {
      init: (_config, state) => all(state.doc),
      apply: (tr, prev, _old, state) => {
        const meta = tr.getMeta(key) as true | typeof LATER | undefined;
        if (meta === true) return all(state.doc);
        const next = tr.docChanged ? edited(prev, tr) : prev;
        return meta === LATER ? caughtUp(next, state.doc) : next;
      },
    },
    props: {
      decorations: (state) => key.getState(state)?.set,
    },
    // A language added or gone, or its grammar read (maybe before this
    // view was made): every block again, as the blocks haven't changed.
    view: (view) => {
      const refresh = () => {
        if (view.isDestroyed) return;
        if (key.getState(view.state)?.version === addedLanguagesVersion())
          return;
        if (!hasAddedLanguageBlock(view.state.doc)) return;
        view.dispatch(view.state.tr.setMeta(key, true));
      };
      queueMicrotask(refresh);
      const stop = onAddedLanguages(refresh);
      let timer: ReturnType<typeof setTimeout> | undefined;
      // What waits is coloured once no composition is open.
      const catchUp = () =>
        afterComposition(() => {
          if (!view.isDestroyed && key.getState(view.state)?.pending.length)
            view.dispatch(view.state.tr.setMeta(key, LATER));
        });
      view.dom.addEventListener("compositionend", catchUp);
      return {
        update(_view, prevState) {
          const pending = key.getState(view.state)?.pending;
          // Each edit puts the colouring off again, until a pause.
          if (!pending?.length || view.state.doc === prevState.doc) return;
          clearTimeout(timer);
          timer = setTimeout(catchUp, COLOUR_AFTER);
        },
        destroy() {
          clearTimeout(timer);
          view.dom.removeEventListener("compositionend", catchUp);
          stop();
        },
      };
    },
  });
}

/** Code blocks' syntax colours. */
export const syntaxHighlightPlugin = $prose(() => highlightPlugin());
