import { openConversationTab } from "../islands/ai-tabs";
import { useEffect, useState } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorRunner } from "../../editor/useEditorRunner";
import type { PendingEdits } from "./useEditorProposals";
import type { AgentConversation } from "../../panels/ai/chat/conversation/conversation-types";
import type { useInlineChat } from "../../panels/ai/chat/quick-ask/useInlineChat";
import { setQuickAskWidget } from "../../panels/ai/chat/quick-ask/quick-ask-widget-plugin";
import { keepClearOfDock } from "../../panels/ai/chat/quick-ask/quick-ask-dock";
import type { AgentPanelFrame } from "../../panels/ai/chat/panel/agent-panel";
import { sendPresetInQuickAsk } from "../../panels/ai/chat/composer-asks";
import type { AiPreset } from "../../panels/ai/chat/quick-ask/ai-presets";

/** Opening, closing and handing on Quick Ask, from every entry point (the
 *  shortcut, the context menu, its own buttons). */
export function useQuickAskControls({
  run,
  inlineChat,
  pendingEdits,
  conversation,
  quickConversation,
  quickAskEl,
  phone,
  isActive,
  agentPanel,
}: {
  run: EditorRunner;
  inlineChat: ReturnType<typeof useInlineChat>;
  pendingEdits: PendingEdits;
  conversation: AgentConversation;
  quickConversation: AgentConversation;
  quickAskEl: HTMLElement | null;
  phone: boolean;
  isActive: boolean;
  agentPanel: AgentPanelFrame;
}) {
  // Quick Ask opens at the caret whatever the panel is doing: it has its own
  // conversation. Closing or starting anew with undecided edits asks first.
  const [chatGuard, setChatGuard] = useState<"close" | "new" | null>(null);

  // The question is moot once the panel is gone or its edits are decided.
  const decidableCount = pendingEdits.decidable.length;
  useEffect(() => {
    if (!inlineChat.visible || decidableCount === 0) setChatGuard(null);
  }, [inlineChat.visible, decidableCount]);

  // On a phone Quick Ask docks to the page, which every tab shares, so only
  // the active tab renders it there.
  const quickAskHost = phone ? (isActive ? document.body : null) : quickAskEl;
  const chatComposer = () =>
    quickAskHost?.querySelector<HTMLTextAreaElement>(".inline-chat textarea") ??
    null;

  /** Docked Quick Ask: keeps its subject above the panel as it opens and
   *  grows. */
  function keepQuickAskTargetInView(first: boolean) {
    const info = inlineChat.chatInfo;
    const target =
      (pendingEdits.focusedPreview ?? pendingEdits.decidable[0])?.from ??
      info?.range?.from ??
      info?.anchor;
    if (target === undefined) return;
    run((ctx) => keepClearOfDock(ctx.get(editorViewCtx), target, first));
  }

  function focusEditor() {
    run((ctx) => ctx.get(editorViewCtx).focus());
  }

  function performChatAction(action: "close" | "new") {
    setChatGuard(null);
    if (action === "close") {
      // Closing mid-reply stops it, or previews keep arriving with no panel
      // to decide them.
      if (quickConversation.busy) quickConversation.stop();
      inlineChat.close();
      focusEditor();
    } else {
      quickConversation.reset();
      inlineChat.close();
      inlineChat.open();
    }
  }

  function requestChatAction(action: "close" | "new") {
    if (pendingEdits.decidable.length > 0) setChatGuard(action);
    else performChatAction(action);
  }

  function openAgentConversation() {
    const wasVisible = inlineChat.visible;
    // A fresh Quick Ask is a fresh question; an open one keeps its exchange.
    if (!wasVisible && !quickConversation.busy) quickConversation.reset();
    const moveTo = inlineChat.open();
    if (moveTo !== null && !phone) {
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(setQuickAskWidget(view.state.tr, moveTo));
      });
    }
    if (wasVisible) chatComposer()?.focus();
  }

  /** The editor menu's one-click action: Quick Ask on the selection,
   *  sending it as if typed there. */
  function runAiPreset(preset: AiPreset) {
    openAgentConversation();
    void sendPresetInQuickAsk(preset);
  }

  function startNewAgentConversation() {
    requestChatAction("new");
  }

  function toggleAgentConversation() {
    const composer = chatComposer();
    if (inlineChat.visible && composer && document.activeElement === composer) {
      requestChatAction("close");
    } else {
      openAgentConversation();
    }
  }

  // "Continue in the panel": the exchange becomes the full conversation,
  // saved to History. Not mid-reply: the turns would be incomplete.
  function expandQuickAsk() {
    if (quickConversation.busy) return;
    const turns = quickConversation.history;
    // A tab of its own where the AI has tabs, never over the one in front;
    // without tabs it takes the live conversation's place, not mid-reply.
    if (turns.length > 0 && !openConversationTab(crypto.randomUUID(), turns)) {
      if (conversation.busy) return;
      conversation.restore(crypto.randomUUID(), turns);
    }
    quickConversation.reset();
    inlineChat.close();
    agentPanel.setOpen(true);
  }

  return {
    chatGuard,
    setChatGuard,
    quickAskHost,
    chatComposer,
    keepQuickAskTargetInView,
    performChatAction,
    requestChatAction,
    openAgentConversation,
    runAiPreset,
    startNewAgentConversation,
    toggleAgentConversation,
    expandQuickAsk,
  };
}
