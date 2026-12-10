import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useLiveConversation } from "../conversation/useConversation";
import { useAttachDocument } from "../conversation/useAttachDocument";
import type { DocumentPort } from "../conversation/document-port";
import type { PendingStatus } from "../../revision/usePendingEdits";
import {
  CHAT_ADOPT_HANDOFF,
  EDITOR_TO_CHAT,
  onWindowEvent,
  type ChatContext,
} from "./chat-bridge";
import { windowIpc } from "../../../../platform/ipc";
import { listenToThisWindow, unlistenAll } from "../../../../platform/events";
import { editInFocus } from "../../../../ui/controls/edit-in-focus";
import { useLatest } from "../../../../platform/utils/hooks/useLatest";
import type { Settings } from "../../../../platform/prefs/SettingsContext";
import { aiRoot } from "../../workspace/ai-root";

type SetContext = Dispatch<SetStateAction<ChatContext | null>>;
type SetStatuses = Dispatch<SetStateAction<Record<string, PendingStatus>>>;

/** The editor's document, as far as this window knows it: its proposals
 *  stream in the editor's window. */
function useAttachedPort(
  docPath: string | null,
  statuses: Record<string, PendingStatus>,
) {
  const statusesNow = useLatest(statuses);
  const port = useMemo(
    (): DocumentPort => ({
      docPath,
      onStreamEvent: () => {},
      proposalStatuses: () => statusesNow.current,
    }),
    [docPath, statusesNow],
  );
  useAttachDocument(true, port);
}

/** The handoff this window was made for, claimed once as it mounts, and
 *  any parked later (a detach while it is open); lost when the editor went
 *  away before it mounted. */
function useClaimHandoff({
  editorLabel,
  setContext,
  setStatuses,
  conversation,
  workspaceRoot,
}: {
  editorLabel: { current: string | null };
  setContext: SetContext;
  setStatuses: SetStatuses;
  conversation: ReturnType<typeof useLiveConversation>;
  workspaceRoot: string | null;
}) {
  const [lost, setLost] = useState(false);
  const restored = useRef(false);
  // Whether any handoff has been claimed. The ref is what the async mount
  // check reads after its await (state would be a stale closure there); the
  // state is what gates rendering.
  const claimedRef = useRef(false);
  const [claimed, setClaimed] = useState(false);

  /**
   * Claims the handoff parked under this window's label (destructive). Through
   * a ref: `conversation` is fresh each render and both callers subscribe once.
   */
  const claimHandoff = useLatest(async () => {
    const handoff = await windowIpc.takeChatHandoff();
    if (!handoff) return false;
    claimedRef.current = true;
    setClaimed(true);
    editorLabel.current = handoff.editorLabel;
    setContext(handoff.state.context);
    setStatuses(handoff.state.statuses);
    // At the handed-over document: this render still has the last one's.
    if (handoff.state.turns.length > 0)
      conversation.restore(handoff.state.conversationId, handoff.state.turns, {
        docPath: handoff.state.context.docPath,
        workspaceRoot,
      });
    return true;
  });

  // Claim the handoff this window was created for. Once-only: StrictMode
  // double-runs mount effects in dev.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    void (async () => {
      // Nothing to carry on from: the editor went away before this mounted.
      // `claimedRef` covers a detach adopted by the listener below while this
      // claim was in flight.
      if (!(await claimHandoff.current()) && !claimedRef.current) setLost(true);
    })();
  }, [claimHandoff]);

  // Detaching while this window is already open parks a second handoff
  // instead of building a window; this event is how the window finds out.
  useEffect(() => {
    return unlistenAll(
      listenToThisWindow(CHAT_ADOPT_HANDOFF, () => {
        void claimHandoff.current();
      }),
    );
  }, [claimHandoff]);
  return { claimed, lost };
}

/** The editor pushes a fresh document/selection whenever either changes,
 *  so the window shows the file the user is actually in and every new
 *  highlight becomes a new selection chip; an ask for a fresh context
 *  waits on the next push (one at a time: refreshContext). */
function useEditorPushes(
  editorLabel: { current: string | null },
  setContext: SetContext,
  setStatuses: SetStatuses,
) {
  // The ask for a fresh context waiting on the editor: one at a time, the
  // sends that want it share it (refreshContext).
  const contextWaiter = useRef<((context: ChatContext) => void) | null>(null);

  const applyContext = useCallback(
    (incoming: ChatContext) => {
      // The push doubles as "this editor is the one talking now", so the reply
      // address moves with the document.
      if (incoming.editorLabel) editorLabel.current = incoming.editorLabel;
      setContext(incoming);
      const waiter = contextWaiter.current;
      contextWaiter.current = null;
      waiter?.(incoming);
    },
    [editorLabel, setContext],
  );

  useEffect(() => {
    return unlistenAll(
      onWindowEvent<ChatContext>(EDITOR_TO_CHAT.context, applyContext),
      // Merged, not replaced: each push carries only the active tab's
      // statuses.
      onWindowEvent<Record<string, PendingStatus>>(
        EDITOR_TO_CHAT.statuses,
        (incoming) => setStatuses((prev) => ({ ...prev, ...incoming })),
      ),
    );
  }, [applyContext, setStatuses]);
  return contextWaiter;
}

/**
 * The chat window's side of a detach: the handoffs it takes on, the editor's
 * pushes of document, selection and proposal statuses, and which editor it
 * is talking to now.
 */
export function useChatWindowHandoff(settings: Settings) {
  const [context, setContext] = useState<ChatContext | null>(null);
  const [statuses, setStatuses] = useState<Record<string, PendingStatus>>({});
  // The editor currently being talked to, read inside callbacks that outlive
  // a render. Every context push re-points it, so one window serves several
  // documents.
  const editorLabel = useRef<string | null>(null);

  const docPath = context?.docPath ?? null;
  // The editor's folder, which this window has none of its own to follow.
  const workspaceRoot = context ? context.workspaceRoot : aiRoot(settings);
  const conversation = useLiveConversation(docPath, workspaceRoot, true);
  useAttachedPort(docPath, statuses);
  const { claimed, lost } = useClaimHandoff({
    editorLabel,
    setContext,
    setStatuses,
    conversation,
    workspaceRoot,
  });
  // Edit › Select All in this window too: macOS's menu sends it to the
  // focused window.
  useEffect(
    () =>
      unlistenAll(
        listenToThisWindow("menu-select-all", () => editInFocus("select-all")),
      ),
    [],
  );

  const contextWaiter = useEditorPushes(editorLabel, setContext, setStatuses);

  return {
    context,
    workspaceRoot,
    statuses,
    lost,
    claimed,
    editorLabel,
    conversation,
    contextWaiter,
  };
}

export type ChatWindowHandoff = ReturnType<typeof useChatWindowHandoff>;
