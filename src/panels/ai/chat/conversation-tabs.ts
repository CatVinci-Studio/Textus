import { describePageTabs } from "../../../editor/document/doc-tabs";
import {
  conversationFor,
  forgetConversation,
} from "./conversation/conversation-registry";
import type { AgentTurn } from "../types";
import { storeAgent, storedAgent } from "./conversation/conversation-agent";

/** Opens conversation `id` (a new one by default) in a tab beside
 *  `from`'s, or the live one's (useAiTabs); false where conversations have
 *  no place to be kept (no folder, no file) or no tabs (iPhone, iPad). */
let opener:
  | ((from: string | null, id?: string, docPath?: string | null) => boolean)
  | null = null;

export function setConversationOpener(open: typeof opener): void {
  opener = open;
}

/** Shows a conversation Textus AI answers in, when the one the AI button
 *  would show is an outside agent's (useAiTabs); false when it isn't. */
let textusAi: (() => boolean) | null = null;

export function setTextusAiOpener(open: typeof textusAi): void {
  textusAi = open;
}

export const showTextusAi = (): boolean => textusAi?.() ?? false;

/** An AI tab's +: a new conversation in a tab of its own beside it, or,
 *  with nowhere to keep more than one, `startOver` in its own. */
export function newConversation(from: string, startOver: () => void): void {
  // Who answers in the one it was asked from answers in the new one.
  const id = crypto.randomUUID();
  const agent = storedAgent(from);
  if (agent !== null) storeAgent(id, agent);
  if (!opener?.(from, id)) startOver();
}

/** A conversation reopened from History, or carried on from Quick Ask
 *  (`turns`), in a tab of its own rather than over the one in front; false
 *  where there are no AI tabs. `docPath`: the document it belongs to, whose
 *  conversations it joins where they are kept per document (no folder). */
export function openConversationTab(
  id: string,
  turns?: AgentTurn[],
  docPath?: string | null,
): boolean {
  if (!opener) return false;
  if (turns) conversationFor(id, null).restore(id, turns);
  if (opener(null, id, docPath)) return true;
  if (turns) forgetConversation(id);
  return false;
}

/** Whether a tab is an AI conversation's. */
export function isConversationTab(
  tab: { view?: { kind: string; view: string } | null } | undefined,
): boolean {
  return tab?.view?.kind === "page" && tab.view.view === "ai";
}

// An AI tab's name until its conversation has one, and its conversation's
// on hover.
describePageTabs("ai", {
  title: (t) => t.agentPanelTitle,
  tip: (tab, t) => tab.view?.title || t.chatNewConversation,
});
