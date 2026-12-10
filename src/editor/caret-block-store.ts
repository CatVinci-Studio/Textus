import { createSubscribers } from "../platform/utils/store";
import {
  caretBlockIn,
  NO_BLOCK,
  sameCaretBlock,
  type CaretBlock,
} from "./caret-block";

/**
 * What is on at each document's caret, read as its editor draws a new
 * state (editor-listener's `drawn`: the DOM and the selection are then the
 * state's) - not a frame after a selectionchange, guessing when the editor
 * has caught up. The format bar subscribes.
 */

const blocks = new Map<string, CaretBlock>();
const changed = createSubscribers();

function put(tabId: string, block: CaretBlock): void {
  const was = blocks.get(tabId) ?? NO_BLOCK;
  if (sameCaretBlock(was, block)) return;
  blocks.set(tabId, block);
  changed.publish();
}

/** Follows the editor drawn in `editor` for tab `tabId`: `drawn` as it
 *  draws a new state, `stop` as it goes. */
export function followCaretBlock(
  tabId: string,
  editor: Element,
): { drawn: () => void; stop: () => void } {
  const drawn = () => put(tabId, caretBlockIn(editor));
  // The caret moved with no new state (into a field elsewhere, or back);
  // a new state draws again, and is read then.
  document.addEventListener("selectionchange", drawn);
  drawn();
  return {
    drawn,
    stop: () => {
      document.removeEventListener("selectionchange", drawn);
      blocks.delete(tabId);
      changed.publish();
    },
  };
}

export const caretBlockOf = (tabId: string): CaretBlock =>
  blocks.get(tabId) ?? NO_BLOCK;

export const subscribeCaretBlocks = changed.subscribe;
