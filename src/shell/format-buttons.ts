import type { ComponentType } from "react";
import type { Strings } from "../platform/i18n/strings";
import type { CaretBlock } from "../editor/caret-block";
import {
  BoldIcon,
  CodeBlockIcon,
  HeadingIcon,
  HighlightIcon,
  InlineCodeIcon,
  ItalicIcon,
  LinkIcon,
  BulletListIcon,
  NumberedListIcon,
  QuoteIcon,
  StrikeIcon,
  TableIcon,
} from "../ui/controls/icons";
import type { TextEventName } from "../platform/utils/events";
import { commandLabel, commandOf } from "../platform/commands/command-table";

/** A format bar button: the command it runs (commands.json) or, for one
 *  that is the caret's block's own (a table's, an image's), the event it
 *  sends; and whether it is on at the caret. */
export type Button = {
  label: (t: Strings) => string;
  keys?: string;
  /** Drawn as an icon, or as short words (an image's width). */
  Icon?: ComponentType<{ className?: string }>;
  text?: (t: Strings) => string;
  on?: (block: CaretBlock) => boolean;
  /** Opens a choice of levels rather than acting at once. */
  picksHeading?: true;
} & (
  | { command: string }
  | { command?: undefined; event: TextEventName; detail?: string }
);

/** A button for the command `id`: its name and key are the table's. */
function button(
  id: string,
  Icon: ComponentType<{ className?: string }>,
  on?: (block: CaretBlock) => boolean,
): Button {
  const command = commandOf(id)!;
  return {
    label: (t) => commandLabel(t, command),
    ...(command.keys ? { keys: command.keys } : {}),
    Icon,
    command: id,
    ...(on ? { on } : {}),
  };
}

export const GROUPS: Button[][] = [
  [
    {
      ...button("toggle-block:heading", HeadingIcon, (b) => b.heading > 0),
      picksHeading: true,
    },
    button("toggle-mark:bold", BoldIcon, (b) => b.bold),
    button("toggle-mark:italic", ItalicIcon, (b) => b.italic),
    button("toggle-mark:strikethrough", StrikeIcon, (b) => b.strike),
    button("toggle-mark:highlight", HighlightIcon, (b) => b.highlight),
    button("toggle-mark:code", InlineCodeIcon, (b) => b.code),
    button("insert-link", LinkIcon),
  ],
  [
    button("toggle-block:bullet-list", BulletListIcon, (b) => b.bulletList),
    button("toggle-block:ordered-list", NumberedListIcon, (b) => b.orderedList),
    button("toggle-block:blockquote", QuoteIcon, (b) => b.quote),
    button("insert-block:code-block", CodeBlockIcon),
    button("insert-block:table", TableIcon, (b) => b.table),
  ],
];
