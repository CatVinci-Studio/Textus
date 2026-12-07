import type { PendingStatus } from "../revision/usePendingEdits";
import { withoutCitationMarkers } from "../citation-markers";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { useLatest } from "../../../platform/utils/hooks/useLatest";
import { useRevealedText } from "./useRevealedText";
import { AgentTurnView } from "./AgentTurnView";
import type { AgentTurn } from "../types";
import { isProposalTool } from "./proposal";
import { ErrorRow } from "./ErrorRow";
import { FlipOnChange } from "../../../ui/motion/flip";
import "../revision/pending-picture.css";
import { ThinkingIndicator } from "./ThinkingIndicator";
import type { ChatMessagesProps } from "./chat-messages-types";
import { itemOf, readTranscript } from "./chat-transcript";
import { ChatItem, ChatItems, type ChatItemsContext } from "./ChatItem";
import { AgentPermission } from "../agents/AgentPermission";
import { AgentPlan } from "../agents/AgentPlan";

/** The statuses a card reaches by being decided, which collapse it. */
const DECIDED: ReadonlySet<PendingStatus> = new Set([
  "accepted",
  "rejected",
  "invalid",
]);

/**
 * The turn history as a list - each turn's item (chat-transcript.ts) drawn
 * by ChatItem - with the busy and error states at its end.
 * Streamed turns render at the same list indexes they settle at, so React
 * keeps the DOM nodes and nothing re-animates.
 */
export function ChatMessages({
  history,
  streaming,
  thoughts,
  busy,
  error,
  selectedText,
  labels,
  proposalStatus,
  onAcceptProposal,
  onRejectProposal,
  onRelocateProposal,
  proposalActions = true,
  proposalSentences,
  onDecideSentence,
  onRevealProposal,
  onLocateText,
  onApplySuggestion,
  noteNumber,
  canRetry,
  onRetry,
  onContinue,
  docPath = null,
  conversation = "",
  onLiveGrow,
}: ChatMessagesProps) {
  const revealFrom = useArrival(busy, history.length);
  // A long conversation draws its newest part; the rest when asked.
  const [drawn, setDrawn] = useState(DRAWN_TURNS);

  // Memoized on the turn lists, NOT on `streaming` itself: text deltas
  // replace the streaming object many times a second while reusing the
  // same turns array, and none of this depends on the text.
  const streamingTurns = streaming?.turns;
  // The live thinking row sits under the question; anything past the
  // question - a step's rows - pushes it up out of the panel's end.
  const thoughtAbove = (streamingTurns?.length ?? 0) > 1;
  // The step the row at the end names: the tool coming in, else the one
  // whose result came last, so a run of edits doesn't flick to "Thinking…".
  const lastTurn = streamingTurns?.at(-1);
  const step =
    streaming?.tool ??
    (lastTurn?.kind === "ToolCall"
      ? lastTurn.name
      : lastTurn?.kind === "ToolResult"
        ? streamingTurns?.find(
            (t): t is Extract<AgentTurn, { kind: "ToolCall" }> =>
              t.kind === "ToolCall" && t.call_id === lastTurn.call_id,
          )?.name
        : undefined);
  const shown = useMemo(
    () => (streamingTurns ? [...history, ...streamingTurns] : history),
    [history, streamingTurns],
  );

  const transcript = useMemo(
    () => readTranscript(shown, noteNumber),
    [shown, noteNumber],
  );
  // The actions are read at the call, so the items keep while only a
  // reply's text moves.
  const latest = useLatest({
    onAcceptProposal,
    onRejectProposal,
    onRelocateProposal,
    onDecideSentence,
    onRevealProposal,
    onLocateText,
    onApplySuggestion,
    onContinue,
  });
  const items = useMemo<ChatItemsContext>(
    () => ({
      labels,
      busy,
      selectedText,
      proposalStatus,
      proposalSentences,
      proposalActions,
      docPath,
      transcript,
      conversation,
      ...actionsOf(latest),
    }),
    [
      labels,
      busy,
      selectedText,
      proposalStatus,
      proposalSentences,
      proposalActions,
      docPath,
      transcript,
      conversation,
      latest,
    ],
  );

  // A decided card shrinks to its status line and what is under it slides
  // up. Only decisions count: an arriving card must not slide the
  // "Thinking…" row through the new cards.
  const decisions = shown
    .flatMap((turn) => {
      if (turn.kind !== "ToolCall" || !isProposalTool(turn.name)) return [];
      const status = proposalStatus(turn.call_id);
      return DECIDED.has(status) ? [`${turn.call_id}:${status}`] : [];
    })
    .join(" ");

  const liveThought = streaming?.thought ?? null;
  const start = Math.max(0, shown.length - drawn);
  const historyLength = history.length;
  // Drawn again when the turns or what they read change, not with each
  // frame of a reply coming in.
  const list = useMemo(
    () => (
      <ChatItems.Provider value={items}>
        {start > 0 && (
          <button
            type="button"
            className="agent-proposal-link chat-earlier"
            onClick={() => setDrawn((n) => n + DRAWN_TURNS)}
          >
            {labels.showEarlier(start)}
          </button>
        )}
        {shown.slice(start).map((turn, at) => {
          const i = start + at;
          const reveal = i >= revealFrom.current;
          // A CSS custom property, which CSSProperties doesn't type. The
          // stagger stops at the third turn.
          const style: CSSProperties | undefined = reveal
            ? ({
                "--reveal-delay": `${Math.min(i - revealFrom.current, 3) * 40}ms`,
              } as CSSProperties)
            : undefined;
          // An exchange's thinking sits under its question, above
          // everything the model did in answer.
          const thought =
            turn.kind !== "User"
              ? null
              : i === historyLength
                ? liveThought
                : (thoughts?.[i] ?? null);
          return (
            <ChatItem
              key={i}
              item={itemOf(turn, transcript)}
              arrival={{ reveal, style }}
              thought={thought}
              last={i === historyLength - 1}
            />
          );
        })}
      </ChatItems.Provider>
    ),
    [
      items,
      shown,
      start,
      transcript,
      thoughts,
      liveThought,
      historyLength,
      labels,
      revealFrom,
    ],
  );

  return (
    <>
      <FlipOnChange
        watch={decisions}
        targets={() =>
          document.querySelectorAll(
            ":is(.inline-chat-messages, .quick-ask-transcript) > *",
          )
        }
      />
      {list}
      {streaming && streaming.text.length > 0 && (
        <LiveReply text={streaming.text} labels={labels} onGrow={onLiveGrow} />
      )}
      {streaming?.plan && streaming.plan.length > 0 && (
        <AgentPlan entries={streaming.plan} label={labels.agentPlan} />
      )}
      {streaming?.permission && (
        <AgentPermission
          pending={streaming.permission}
          label={labels.agentPermission}
        />
      )}
      {/* Shown at the bottom once a step's rows push the thinking row out of
          sight, and under a reply once it has paused, so the panel never
          looks stuck. Re-keyed by each delta, it waits again. */}
      {busy &&
        !streaming?.permission &&
        (streaming?.thought?.since == null || thoughtAbove) && (
          <ThinkingIndicator
            key={step ?? streaming?.text.length ?? 0}
            after={!!streaming?.text && !step}
            soon={!streaming?.text && !step && !streaming?.thought}
            waitedFor={labels.waitedFor}
            label={
              step === "generate_image"
                ? labels.generatingImage
                : step === "propose_edit"
                  ? labels.writingEdit
                  : step === "add_comment"
                    ? labels.writingNotes
                    : labels.thinking
            }
          />
        )}
      {error && (
        <ErrorRow
          error={error}
          retryLabel={labels.retry}
          onRetry={canRetry ? onRetry : null}
          explanations={labels.aiErrors}
        />
      )}
    </>
  );
}

/** How many of a conversation's newest turns are drawn, and how many more
 *  each "show earlier" adds. */
const DRAWN_TURNS = 80;

/** Where this request's turns start: those fade in as they come. */
function useArrival(busy: boolean, length: number) {
  const revealFrom = useRef(0);
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (busy && !wasBusy.current) revealFrom.current = length;
    wasBusy.current = busy;
  }, [busy, length]);
  return revealFrom;
}

/** The reply still coming in, revealed at a steady pace: only this redraws
 *  each frame, not the conversation above it. */
function LiveReply({
  text,
  labels,
  onGrow,
}: {
  text: string;
  labels: ChatMessagesProps["labels"];
  onGrow?: () => void;
}) {
  const shown = useRevealedText(text, true);
  useLayoutEffect(() => onGrow?.(), [shown, onGrow]);
  return (
    <div className="turn-reveal agent-streaming">
      <AgentTurnView
        turn={{ kind: "Assistant", text: withoutCitationMarkers(shown, true) }}
        labels={labels}
        live
      />
    </div>
  );
}

type Actions = Pick<
  ChatItemsContext,
  | "onAcceptProposal"
  | "onRejectProposal"
  | "onRelocateProposal"
  | "onDecideSentence"
  | "onRevealProposal"
  | "onLocateText"
  | "onApplySuggestion"
  | "onContinue"
>;
type Call = (...args: unknown[]) => unknown;

/** Each action as a call through `latest`, so the set keeps its identity;
 *  one not given stays absent. */
function actionsOf(latest: RefObject<Actions>): Actions {
  // cast: Actions is a record of optional calls; read it by name.
  const now = latest.current as unknown as Record<string, Call | undefined>;
  const out: Record<string, Call> = {};
  for (const name of Object.keys(now))
    if (now[name])
      out[name] = (...args) =>
        // cast: as above, the latest set read by name.
        (latest.current as unknown as Record<string, Call | undefined>)[name]?.(
          ...args,
        );
  // cast: built name by name from the given set, so the same keys.
  return out as unknown as Actions;
}
