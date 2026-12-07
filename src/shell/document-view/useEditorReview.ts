import { useEditorPane, useReviewBar } from "./useReviewBar";
import { useIllustrateParagraph } from "./useIllustrateParagraph";
import { usePaperWriter } from "./usePaperWriter";
import { useTourSignals } from "./useTourSignals";
import type { EditorSetup } from "./useEditorSetup";
import type { EditorChat } from "./useEditorChat";
import { useRevisionAnnouncements } from "../../panels/ai/revision/useRevisionAnnouncements";
import { useReviewNotes } from "../../panels/ai/margin/useReviewNotes";
import { useTellMarginRoom } from "../../panels/ai/margin/margin-room";
import type { Settings } from "../../platform/prefs/SettingsContext";
import type { Strings } from "../../platform/i18n/strings";
import type { TourAi } from "../../platform/utils/events";

/**
 * Reviewing one tab's document: the review bar, announcements, the margin's
 * notes and changes, illustrating a paragraph, and the tour's signal.
 */
export function useEditorReview({
  setup,
  chat,
  filePath,
  isActive,
  phone,
  settings,
  tour,
  t,
}: {
  setup: EditorSetup;
  chat: EditorChat;
  filePath: string | null;
  isActive: boolean;
  phone: boolean;
  settings: Settings;
  tour: TourAi | null;
  t: Strings;
}) {
  const { run, inlineChat } = setup;
  const { pendingEdits, conversation, quickConversation, agentPanel } = chat;
  const pane = useEditorPane();
  const bar = useReviewBar({
    run,
    pendingEdits,
    isActive,
    phone,
    quickAskVisible: inlineChat.visible,
    panelShown: chat.panelShown,
    agentPanel,
  });

  useRevisionAnnouncements({
    active: isActive,
    stops: pendingEdits.reviewStops.length,
    streaming: pendingEdits.reviewStreaming,
    position: pendingEdits.stopIndex,
    t,
    lang: settings.language,
  });

  const notes = useReviewNotes({
    isActive,
    run,
    reviewNotesRef: setup.reviewNotesRef,
    noMarginRef: setup.noMarginRef,
    conversation,
    quickConversation,
    pendingEdits,
    revisionDisplay: settings.revisionDisplay,
    agentPanel,
    t,
    showAiNotice: setup.notice.showAiNotice,
    filePath,
  });

  useTellMarginRoom(isActive, notes.noMargin);

  useTourSignals({
    tour,
    undecidedRevisions: pendingEdits.decidable.length,
  });

  const illustrateParagraph = useIllustrateParagraph({
    run,
    proposals: chat.proposals,
    agentPanel,
    t,
  });

  const writePaper = usePaperWriter({
    run,
    conversation,
    storePicture: chat.proposals.storePicture,
    agentPanel,
    settings,
    filePath,
    isActive,
    t,
  });

  return {
    ...pane,
    ...bar,
    notes,
    illustrateParagraph,
    writePaper,
  };
}

export type EditorReview = ReturnType<typeof useEditorReview>;
