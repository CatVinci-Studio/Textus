import { liftEmptyBlock } from "@milkdown/kit/prose/commands";
import { splitListItem } from "@milkdown/kit/prose/schema-list";
import type { Command } from "@milkdown/kit/prose/state";
import { isImeKey } from "../../platform/utils/ime";
import { SHIFT_WITH_ENTER_MS } from "../../platform/utils/timing";
import { stateWithLiveSelection } from "../live-selection";
import {
  enterInTable,
  frontMatterFromFirstLine,
  leaveBlock,
  leaveTextBlockOnEmptyLastLine,
  lineBreakInTableCell,
  newlineInCode,
  pipeRowToTable,
  ruleFromDashes,
  shiftEnterWithTrailingBreak,
  shiftEnterWithoutBreak,
  spacesAfterCaret,
  splitInlineCode,
  splitTask,
} from "./block-enter";
import { unnumberItem } from "./list-backspace";
import { LEAVE, type Pressed, type TypingGroup } from "./rule";

/** `command` as a rule runs it: on the selection as the page has it now. */
const does =
  (command: Command) =>
  ({ view }: Pressed) =>
    command(stateWithLiveSelection(view), view.dispatch, view);

/** Enter in a list item, as the list's own keymap has it. */
const splitItem: Command = (state, dispatch) => {
  const item = state.schema.nodes.list_item;
  return !!item && splitListItem(item)(state, dispatch);
};

/**
 * The block rules: what Enter and Backspace make of the block the caret is
 * in - a list, a quote, a table, code. They follow one rule: Enter on an
 * empty line leaves the block, Mod+Enter leaves it from anywhere. Asked
 * after the rules of the text itself (marks, brackets, formulas) and the
 * keys of headings and links, ahead of the keymaps, where a line with no
 * rule of its own splits in two.
 */
export const BLOCK_RULES: TypingGroup = {
  name: "blocks",
  stage: "block",
  writing: true,
  rules: [
    {
      name: "block: Enter of an input method",
      on: "Enter",
      when: "the Enter is an input method's own (it commits the composition)",
      becomes: "what the input method makes of it",
      run: ({ view, event }) => (isImeKey(event, view) ? LEAVE : false),
    },
    {
      name: "block: Shift down with Enter",
      on: "Enter",
      held: "shift",
      when: "Shift went down in the same stroke as Enter (macOS Pinyin switches 中/英 with a Shift tap that can overlap it)",
      becomes: "what Enter alone becomes",
      run: ({ view, event, sinceShift }) => {
        if (sinceShift >= SHIFT_WITH_ENTER_MS) return false;
        const plain = new KeyboardEvent("keydown", {
          key: "Enter",
          code: event.code,
          keyCode: 13,
        });
        return !!view.someProp("handleKeyDown", (f) => f(view, plain));
      },
    },
    {
      name: "block: Enter after --- on the first line",
      on: "Enter",
      held: "none",
      when: 'the document\'s first line is "---" alone',
      becomes: "a front matter block, as in Typora",
      run: does(frontMatterFromFirstLine),
    },
    {
      name: "block: Enter after three dashes",
      on: "Enter",
      held: "none",
      when: 'the line is "---" or "___" alone',
      becomes: "a rule, the caret on a new line below it",
      run: does(ruleFromDashes),
    },
    {
      name: "block: Enter in inline code",
      on: "Enter",
      held: "none",
      when: "the caret is in inline code, a wikilink or an embed",
      becomes: "the span split in two, one on each line",
      run: does(splitInlineCode),
    },
    {
      name: "table: Enter in a cell",
      on: "Enter",
      held: "none",
      when: "the caret is in a table cell",
      becomes:
        "the caret a row down; on the last row, a new row; on a new last row left empty, out of the table",
      run: does(enterInTable),
    },
    {
      name: "table: Enter after a typed row",
      on: "Enter",
      held: "none",
      when: 'the paragraph is a typed "| a | b |"',
      becomes: "a table with that header row, the caret in its first cell",
      run: does(pipeRowToTable),
    },
    {
      name: "code: Enter on an empty last line",
      on: "Enter",
      held: "none",
      when: "the caret is on the empty last line of a code or formula block (a code block, with Enter twice leaving it in Settings)",
      becomes: "that line gone, the caret below the block",
      run: (pressed) => {
        const state = stateWithLiveSelection(pressed.view);
        return state.selection.$from.parent.type.name === "code_block" &&
          !pressed.options.codeEnterTwiceLeaves()
          ? false
          : leaveTextBlockOnEmptyLastLine(state, pressed.view.dispatch);
      },
    },
    {
      name: "task: Enter in a task",
      on: "Enter",
      held: "none",
      when: "the caret is in a task item",
      becomes:
        "a new task left to do; an empty task nested in a list, one level up and still a task",
      run: does(splitTask),
    },
    {
      name: "code: Enter in a code block",
      on: "Enter",
      held: "none",
      when: "the caret is in a code or formula block",
      becomes: "a new line, indented as the one above",
      run: does(newlineInCode),
    },
    {
      name: "block: Enter before spaces",
      on: "Enter",
      held: "none",
      when: "spaces follow the caret, outside code",
      becomes: "the spaces gone, then the line split as usual",
      run: ({ view }) => {
        const trimmed = spacesAfterCaret(stateWithLiveSelection(view));
        if (trimmed) view.dispatch(trimmed);
        return false;
      },
    },
    {
      name: "list: Enter in an item",
      on: "Enter",
      held: "none",
      when: "the caret is in a list item",
      becomes:
        "a new item below; from an empty item, out of its list (a nested one, one level up)",
      run: does(splitItem),
    },
    {
      name: "quote: Enter on an empty line",
      on: "Enter",
      held: "none",
      when: "the caret is on an empty line inside a quote or an alert",
      becomes: "the line out of the quote",
      run: does(liftEmptyBlock),
    },
    {
      name: "block: Mod+Enter in a table or a quote",
      on: "Enter",
      held: "mod",
      when: "the caret is in a table, a quote or an alert",
      becomes: "a new line below the innermost one",
      run: does(leaveBlock),
    },
    {
      name: "block: Shift+Enter where no line break can be",
      on: "Enter",
      held: "shift",
      when: "the caret is in a heading, or a code or formula block",
      becomes: "the heading split in two; in code, a new line",
      run: does(shiftEnterWithoutBreak),
    },
    {
      name: "table: Shift+Enter in a cell",
      on: "Enter",
      held: "shift",
      when: "the caret is in a table cell",
      becomes: "a line break in the cell, saved as <br>",
      run: does(lineBreakInTableCell),
    },
    {
      name: "block: Shift+Enter after a line break",
      on: "Enter",
      held: "shift",
      when: "the paragraph already ends in a line break",
      becomes: "a new paragraph from the caret on, the break gone",
      run: does(shiftEnterWithTrailingBreak),
    },
    {
      name: "list: Backspace at an item's start",
      on: "Backspace",
      held: "none",
      when: "the caret is at the start of a task or a numbered item",
      becomes:
        "body text between two lists, the numbered items after it from 1 again",
      run: ({ view, event }) => {
        const tr = !isImeKey(event, view) && unnumberItem(view.state);
        if (!tr) return false;
        view.dispatch(tr);
        return true;
      },
    },
  ],
};
