import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import {
  Decoration,
  DecorationSet,
  type EditorView,
} from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { textWithPositions } from "../text-positions";
import { takeKeys } from "../take-keys";
import { revealPosition } from "../reveal-position";

interface Landing {
  from: number;
  to: number;
}

const landingKey = new PluginKey<DecorationSet>("search-landing");

/**
 * The words a folder search found, where its hit opened the document: in
 * the textblock holding `pos` (the end of the hit's line), ignoring case as
 * the search does - the last occurrence starting before `pos`, the line's
 * own, else the block's first. Null when the block doesn't hold them.
 */
export function foundNear(
  doc: ProseNode,
  pos: number,
  words: string,
): Landing | null {
  const needle = words.trim().toLowerCase();
  if (!needle) return null;
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  const block = $pos.parent;
  if (!block.isTextblock) return null;
  const start = $pos.start();
  const { text, positions } = textWithPositions(
    doc,
    start,
    start + block.content.size,
  );
  const lower = text.toLowerCase();
  let best: Landing | null = null;
  for (
    let at = lower.indexOf(needle);
    at >= 0;
    at = lower.indexOf(needle, at + 1)
  ) {
    const found = {
      from: positions[at],
      to: positions[at + needle.length - 1] + 1,
    };
    if (!best || found.from < pos) best = found;
    if (found.from >= pos) break;
  }
  return best;
}

/**
 * Marks a folder search's words where its hit opened the document, as Find
 * marks its current match, until the next edit or the caret moves on. Never
 * a change to the document.
 */
export const searchLandingPlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: landingKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, prev, before) {
          const landing = tr.getMeta(landingKey) as Landing | undefined;
          if (landing)
            return DecorationSet.create(tr.doc, [
              Decoration.inline(landing.from, landing.to, {
                class: "find-match find-match-active",
              }),
            ]);
          // Gone with the next edit, or once the caret moves on.
          const stays = !tr.docChanged && tr.selection.eq(before.selection);
          return stays ? prev : DecorationSet.empty;
        },
      },
      props: {
        decorations: (state) => landingKey.getState(state),
      },
    }),
);

/** `pos`, or before the bold or link it opens: typing there goes on
 *  in the plain text, not into the enclosure. */
function outside(doc: ProseNode, pos: number): number {
  let $pos = doc.resolve(pos);
  while ($pos.parent.isInline && $pos.parentOffset === 0)
    $pos = doc.resolve($pos.before());
  return $pos.pos;
}

/**
 * Lands on `words` near `pos`: the caret before them (typing goes on there,
 * nothing selected to be typed over), the words marked, brought a third of
 * the way down the page with the pulse every jump plays. False when they
 * aren't there.
 */
export function landOnFound(
  view: EditorView,
  pos: number,
  words: string,
): boolean {
  const found = foundNear(view.state.doc, pos, words);
  if (!found) return false;
  view.dispatch(
    view.state.tr
      .setSelection(
        TextSelection.create(
          view.state.doc,
          outside(view.state.doc, found.from),
        ),
      )
      .setMeta(landingKey, found),
  );
  takeKeys(view);
  revealPosition(view, found.from);
  return true;
}
