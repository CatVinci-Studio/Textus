import { ChatWindowApp } from "../ai/chat/window/ChatWindowApp";
import { AgentTabs } from "./islands/AgentTabs";
import "../engine/controls/tabs/TabBar.css";
import "../engine/tokens/layout-tokens.css";
import "./islands/agent-tabs.css";
import { useMenuKeyScope } from "./menu/front-window-menu";

/** The detached chat window: one AI island under its row of conversations,
 *  the docked panel's tabs (AgentTabs), its row's insets as the editor's rows'. */
export function ChatWindowRoot() {
  // A Mac's bar takes ⌘B from its composer: it must know the keys are in
  // a field here, not in the document of the editor window behind.
  useMenuKeyScope();
  return <ChatWindowApp tabs={(props) => <AgentTabs {...props} />} />;
}
