import { IconButton } from "../../../../ui/controls/IconButton";
import { PanelHeader } from "../../../../ui/controls/PanelHeader";
import { type ReactNode } from "react";
import { useKeyScope } from "../../../../platform/utils/keys/useKeyScope";
import {
  DetachIcon,
  PlusIcon,
  ProjectIcon,
} from "../../../../ui/controls/icons";

interface AgentPanelLabels {
  title: string;
  newConversation: string;
  popOut: string;
  /** What the AI keeps for the project, behind its button. */
  project: string;
}

export type AgentPanelTab = "chat" | "memory";

/** Esc goes back to the conversation while Memory shows, unless something
 *  took it first (a field, a menu) or focus is elsewhere in the window. */
function useEscapeBack(on: boolean, back: () => void) {
  useKeyScope(on, {
    close: back,
    escapeFrom: (at) =>
      !at || at === document.body || !!at.closest(".agent-panel-view"),
  });
}

/**
 * The docked panel's chrome: a header row over the conversation, or over
 * the project's Memory view while its button is pressed. The conversation
 * stays mounted while Memory shows, so its scroll, draft and any arriving
 * reply stay put.
 */
export function AgentPanelView({
  labels,
  onNewConversation,
  onPopOut,
  history,
  memory,
  tab,
  onTabChange: setTab,
  children,
}: {
  labels: AgentPanelLabels;
  onNewConversation: () => void;
  /** Absent where the chat cannot be detached into its own window (iOS):
   *  the button is not drawn. */
  onPopOut?: () => void;
  /** The history button and its list. */
  history: ReactNode;
  /** The Memory view's content, drawn only while it shows. */
  memory?: () => ReactNode;
  /** What shows, kept by the panel's frame so it survives the switch to
   *  another document's editor. */
  tab: AgentPanelTab;
  onTabChange: (tab: AgentPanelTab) => void;
  children: ReactNode;
}) {
  const showingMemory = tab === "memory" && !!memory;
  useEscapeBack(showingMemory, () => setTab("chat"));
  return (
    <section className="agent-panel-view" aria-label={labels.title}>
      <PanelHeader
        className="agent-panel-header"
        actionsClassName="agent-panel-actions"
        title={
          showingMemory && (
            <h2 className="agent-panel-heading">{labels.project}</h2>
          )
        }
      >
        {memory && (
          <IconButton
            className="tx-icon-button inline-chat-header-button"
            label={labels.project}
            pressed={showingMemory}
            onClick={() => setTab(showingMemory ? "chat" : "memory")}
          >
            <ProjectIcon />
          </IconButton>
        )}
        {history}
        <IconButton
          className="tx-icon-button inline-chat-header-button"
          label={labels.newConversation}
          onClick={() => {
            setTab("chat");
            onNewConversation();
          }}
        >
          <PlusIcon />
        </IconButton>
        {onPopOut && (
          <IconButton
            className="tx-icon-button inline-chat-header-button"
            label={labels.popOut}
            onClick={onPopOut}
          >
            <DetachIcon />
          </IconButton>
        )}
      </PanelHeader>
      <div className="agent-panel-body" hidden={showingMemory}>
        {children}
      </div>
      {showingMemory && (
        <div className="agent-panel-memory" aria-label={labels.project}>
          {memory()}
        </div>
      )}
    </section>
  );
}
