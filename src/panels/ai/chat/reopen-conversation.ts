import { openDocument } from "../../../platform/utils/open-document";
import { fill } from "../../../platform/i18n/fill";
import {
  deleteConversation,
  loadConversationTurns,
  type ChatSummary,
} from "./chat-history";
import { requestChatRestore, type ChatRestore } from "./chat-restore";
import { openConversationTab } from "./conversation-tabs";
import { fs } from "../../../platform/ipc";
import { showConfirm } from "../../../ui/controls/app-dialog";
import { basename } from "../../../platform/utils/path";
import type { Strings } from "../../../platform/i18n/strings";

/** Where a reopened conversation lands: the surface that takes it, and how
 *  that surface brings its document up. */
export interface ReopenTarget {
  restore: (restore: ChatRestore) => void;
  openDocument: (path: string) => void;
}

/** The docked panel's: the editor of the conversation's document claims it,
 *  in a tab of this window. */
const PANEL_REOPEN: ReopenTarget = {
  // In a tab of its own where the AI has tabs, never over the one in front.
  restore: (restore) => {
    if (!openConversationTab(restore.id, undefined, restore.docPath))
      requestChatRestore(restore);
  },
  openDocument: (path) => openDocument(path),
};

/**
 * Reopens a past conversation with its own document, never whichever is on
 * screen, where its next save would file it wrongly. If that document is
 * gone, it continues in the current one only if the user says so.
 */
export async function reopenConversation(
  entry: ChatSummary,
  t: Strings,
  target: ReopenTarget = PANEL_REOPEN,
) {
  let turns;
  try {
    turns = await loadConversationTurns(entry.id);
  } catch {
    return;
  }
  // Listed, but its file is gone (deleted by hand): the line points nowhere.
  if (!turns) return deleteConversation(entry.id);
  const { id, docPath } = entry;
  if (!docPath) return target.restore({ id, turns, docPath: null });
  if (await documentExists(docPath)) {
    target.restore({ id, turns, docPath });
    target.openDocument(docPath);
    return;
  }
  const continueHere = await showConfirm(
    fill(t.chatHistoryMissingText, { name: basename(docPath) }),
    {
      title: t.chatHistoryMissingTitle,
      okLabel: t.chatHistoryContinueHere,
      cancelLabel: t.cancel,
    },
  );
  if (continueHere) target.restore({ id, turns, docPath: null });
}

// Read rather than stat'ed: a document picked in the iOS Files app has no
// mtime to ask for, only text.
function documentExists(path: string): Promise<boolean> {
  return fs.readTextFile(path).then(
    () => true,
    () => false,
  );
}
