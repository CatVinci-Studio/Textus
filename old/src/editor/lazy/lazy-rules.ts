import type { Node as ProseNode } from "@milkdown/kit/prose/model";

// The one rule for what is drawn only near the screen: a long document's
// blocks (lazy-blocks-*) and the heavy views in them (draw-when-visible).

/** Something not drawn this near the screen, in screens above and below,
 *  has everything within DRAW_AHEAD_SCREENS drawn at once: each change to
 *  a long document's blocks restyles all of them (tens of ms in WebKit),
 *  so they change in a few large steps, not a little every frame. */
export const DRAW_SCREENS = 1;
export const DRAW_AHEAD_SCREENS = 2;
/** How far drawn things stay drawn, in screens: the gap keeps one scrolled
 *  just past the edge from being drawn and let go over and over. */
export const KEEP_SCREENS = 4;

/** Marks a heavy view not drawn now: not yet, or let go far from the screen. */
export const PENDING_ATTR = "data-draw-pending";
/** Marks a block's placeholder. */
export const PLACEHOLDER_CLASS = "lazy-block";

/** What a node costs to draw, in characters of plain text: a formula is
 *  KaTeX's dozens of elements, a diagram an SVG, an embedded note a whole
 *  editor. */
const WEIGHTS: Record<string, number> = {
  math_inline: 300,
  math_block: 1500,
  html: 800,
  image: 1500,
  obsidian_embed: 5000,
};
const DIAGRAM_WEIGHT = 4000;

function nodeWeight(node: ProseNode): number {
  if (node.type.name === "code_block")
    return node.attrs.language === "mermaid" ? DIAGRAM_WEIGHT : 0;
  return WEIGHTS[node.type.name] ?? 0;
}

/** Each top-level block's weight, by node: an unchanged block keeps its
 *  node, so an edit weighs only the block it touched. */
const blockWeights = new WeakMap<ProseNode, number>();
const docWeights = new WeakMap<ProseNode, number>();

export function blockWeight(block: ProseNode): number {
  let found = blockWeights.get(block);
  if (found === undefined) {
    found = block.nodeSize + nodeWeight(block);
    block.descendants((node) => {
      found! += nodeWeight(node);
    });
    blockWeights.set(block, found);
  }
  return found;
}

/** How heavy a document is to draw: its text and what draws heavily. */
function docWeight(doc: ProseNode): number {
  let found = docWeights.get(doc);
  if (found === undefined) {
    found = 0;
    for (let i = 0; i < doc.childCount; i++) found += blockWeight(doc.child(i));
    docWeights.set(doc, found);
  }
  return found;
}

/** What a document's first drawing affords, by weight: blocks out from
 *  the caret's are drawn up to it before anything is measured (a shorter
 *  document whole, as it opens), the rest as they come near the screen. */
export const FIRST_DRAW_WEIGHT = 150_000;

/** Above this weight heavy views wait to be drawn until they come near
 *  the screen; below it they are drawn at once (still let go far away). */
const VIEWS_WAIT_WEIGHT = 100_000;

export function viewsWaitForScreen(doc: ProseNode): boolean {
  return docWeight(doc) > VIEWS_WAIT_WEIGHT;
}

/** Whether a document's blocks far from the screen are let go: not one
 *  its first drawing affords whole. Letting go of them would save nothing
 *  worth a restyle, and would put estimated heights where measured ones
 *  were. Crossing it redraws nothing: what is drawn stays drawn until the
 *  page rests far from it. */
export function releasesFarBlocks(doc: ProseNode): boolean {
  return docWeight(doc) > FIRST_DRAW_WEIGHT;
}
