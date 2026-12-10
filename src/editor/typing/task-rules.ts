import { TextSelection } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterComposition } from "../../platform/utils/ime";
import type { TypingGroup } from "./rule";

// With a Chinese IME, "[" and "]" type as 【 and 】, so the GFM "[ ] " rule
// never fires: an item starting 【】 or 【x】 (or ［］, "[]"), or a paragraph
// starting "- 【】", becomes a task, what follows the box its text. The box
// is what is before the caret, with a 】 paired after it. Typed input and IME
// commits only, never a paste.
const BOX = "[【［[]\\s*([xX√✓]?)\\s*";
const CLOSE = /^\s*[】］\]]/;
const CJK_TASK = new RegExp(`^\\s*${BOX}(?:[】］\\]]\\s*)?$`);
const CJK_TASK_PARAGRAPH = new RegExp(
  `^\\s*[-*+]\\s*${BOX}(?:[】］\\]]\\s*)?$`,
);

/** The box `before` the caret ends with, closed there or by a paired 】
 *  `after` it: whether it is ticked, and how much of `after` it takes. */
function boxAt(
  pattern: RegExp,
  before: string,
  after: string,
): { checked: boolean; taken: number } | null {
  const match = pattern.exec(before);
  if (!match) return null;
  if (/[】］\]]\s*$/.test(before))
    return { checked: match[1] !== "", taken: after.match(/^\s*/)![0].length };
  const close = CLOSE.exec(after);
  if (!close) return null;
  const rest = after.slice(close[0].length);
  return {
    checked: match[1] !== "",
    taken: close[0].length + rest.match(/^\s*/)![0].length,
  };
}

// The document and caret right after a conversion: a space typed while both
// are still current is the separator of "[ ] " and is dropped.
const converted = new WeakMap<EditorView, { doc: ProseNode; pos: number }>();

function markConverted(view: EditorView) {
  converted.set(view, {
    doc: view.state.doc,
    pos: view.state.selection.head,
  });
}

function convertCjkTask(
  view: EditorView,
  // The paragraph's text before the caret once this input lands, and after.
  before: string,
  after: string,
  // Where the paragraph's text after the caret starts now.
  afterAt: number,
): boolean {
  const { state } = view;
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type.name !== "paragraph") return false;
  const paraStart = $from.start();
  const item = $from.depth >= 2 ? $from.node($from.depth - 1) : null;

  if (item?.type.name === "list_item" && $from.index($from.depth - 1) === 0) {
    const box = boxAt(CJK_TASK, before, after);
    if (!box || item.attrs.checked != null) return false;
    const tr = state.tr
      .delete(paraStart, afterAt + box.taken)
      .setNodeMarkup($from.before($from.depth - 1), undefined, {
        ...item.attrs,
        checked: box.checked,
      });
    tr.setSelection(TextSelection.create(tr.doc, paraStart));
    view.dispatch(tr.scrollIntoView());
    markConverted(view);
    return true;
  }

  const box = boxAt(CJK_TASK_PARAGRAPH, before, after);
  const { bullet_list, list_item, paragraph } = state.schema.nodes;
  if (!box || item?.type.name === "list_item") return false;
  if (!bullet_list || !list_item || !paragraph) return false;
  // Only where a list can stand in for the paragraph: in a table cell it
  // would split the table.
  const index = $from.index($from.depth - 1);
  if (
    !$from.node($from.depth - 1).canReplaceWith(index, index + 1, bullet_list)
  )
    return false;
  // What follows the box stays, marks and all, as the task's text.
  const rest = $from.parent.content.cut(afterAt + box.taken - paraStart);
  const list = bullet_list.create(null, [
    list_item.create({ checked: box.checked }, paragraph.create(null, rest)),
  ]);
  const start = $from.before();
  const tr = state.tr.replaceWith(start, $from.after(), list);
  // Inside the new paragraph: list, item, paragraph openings.
  tr.setSelection(TextSelection.create(tr.doc, start + 3));
  view.dispatch(tr.scrollIntoView());
  markConverted(view);
  return true;
}

/** Whether the view's last change was a box made here, the caret still
 *  where it left it; asked once. */
function justConverted(view: EditorView): boolean {
  const last = converted.get(view);
  converted.delete(view);
  return last?.doc === view.state.doc && last.pos === view.state.selection.head;
}

const CLOSER = /^[\]】］]$/;

/**
 * A task box typed with a Chinese input method, where the keys of "[ ]"
 * give 【】: the box an item or a "- " paragraph starts with becomes the
 * item's check box. Typed input and commits only, never a paste.
 */
export const TASK_RULES: TypingGroup = {
  name: "task boxes",
  stage: "inline",
  writing: true,
  rules: [
    {
      name: "task: the box typed",
      on: "text",
      when: "the character completes 【】, 【x】, ［］ or [] at an item's start, or after \"- \" at a paragraph's",
      becomes:
        "a task item, ticked or not; the box's own closer and the space after it are then dropped",
      run: ({ view, from, to, text }) => {
        const made = justConverted(view);
        if (made && text === " ") return true;
        // A box made at its paired "[ ]" before its "]" was typed: that "]",
        // and the space after it.
        if (made && CLOSER.test(text)) {
          markConverted(view);
          return true;
        }
        const { $from } = view.state.selection;
        if ($from.parent.type.name !== "paragraph") return false;
        const start = $from.start();
        return convertCjkTask(
          view,
          view.state.doc.textBetween(start, from) + text,
          view.state.doc.textBetween(to, $from.end()),
          to,
        );
      },
    },
    {
      name: "task: the box committed",
      on: "commit",
      when: "an input method committed the character that completes the box",
      becomes: "a task item, as when it is typed",
      // A commit doesn't come as typed text; looked at once it is read back
      // in and a committed 【 has its 】.
      run: ({ view, text }) =>
        afterComposition(() => {
          if (view.isDestroyed) return;
          const { $from } = view.state.selection;
          if ($from.parent.type.name !== "paragraph") return;
          // The 】 of a box made at its paired 【】, as above.
          const last = converted.get(view);
          if (
            CLOSER.test(text) &&
            $from.parent.textContent === text &&
            last?.pos === $from.pos - text.length
          ) {
            view.dispatch(view.state.tr.delete($from.start(), $from.end()));
            markConverted(view);
            return;
          }
          convertCjkTask(
            view,
            view.state.doc.textBetween($from.start(), $from.pos),
            view.state.doc.textBetween($from.pos, $from.end()),
            $from.pos,
          );
        }),
    },
  ],
};
