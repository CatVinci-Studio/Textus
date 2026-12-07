import { type Dispatch, type SetStateAction, useRef } from "react";
import { Editor, editorViewCtx } from "@milkdown/kit/core";
import { listenerCtx } from "../../editor/editor-listener";
import { useEditor } from "@milkdown/react";
import {
  withEditorExtensions,
  type PendingEditCallbacks,
} from "./editor-extensions";
import type { DocumentReporting } from "./useDocumentReporting";
import { effectiveRevisionDisplay } from "../../panels/ai/revision/revision-display";
import { usePhoneLayout } from "../../ui/controls/usePhoneLayout";
import { useLatest } from "../../platform/utils/hooks/useLatest";
import type { ReviewNote } from "../../panels/ai/margin/review-notes-plugin";
import type { Settings } from "../../platform/prefs/SettingsContext";
import type { Strings } from "../../platform/i18n/strings";
import type { TourAi } from "../../platform/utils/events";
import { configureEditorRoot } from "../../editor/editor-extensions";
import { leftAtAll } from "../../editor/tab-left";
import { catchUp } from "../../editor/opened-from";
import { registerTabEditor } from "../../editor/tab-editor";
import { takeKeys } from "../../editor/take-keys";
import { followCaretBlock } from "../../editor/caret-block-store";
import {
  documentChangedForPlugins,
  selectionChangedForPlugins,
} from "./plugins/plugin-events";

/** Ref-indirected callbacks the plugin chain reads at call time: the chain
 *  is built once on mount, before the hooks that own them exist. */
interface EditorBridges {
  pendingEditActionsRef: { current: PendingEditCallbacks };
  onSelectionChangeRef: { current: () => void };
  noMarginRef: { current: boolean };
  reviewNotesRef: {
    current: {
      onChange: (notes: ReviewNote[]) => void;
      onBadge: (id: string, el: HTMLElement) => void;
    };
  };
}

/** Builds this tab's Milkdown instance, with the listener that reports the
 *  document. */
export function useTextusEditor({
  tabId,
  initialValue,
  reporting,
  settingsRef,
  filePathRef,
  isActiveRef,
  tourRef,
  tRef,
  setQuickAskEl,
  requestImageName,
}: {
  tabId: string;
  initialValue: string;
  reporting: DocumentReporting;
  // The chain is built once, so plugins read live values through these refs.
  settingsRef: { readonly current: Settings };
  filePathRef: { readonly current: string | null };
  isActiveRef: { readonly current: boolean };
  tourRef: { readonly current: TourAi | null };
  tRef: { readonly current: Strings };
  setQuickAskEl: Dispatch<SetStateAction<HTMLElement | null>>;
  requestImageName: (stem: string, extension: string) => Promise<string | null>;
}): EditorBridges {
  const { reportedDocRef, onMounted, reportDoc, liveRef } = reporting;
  // The real accept/reject/sync come from usePendingEdits, which needs `run`
  // from after the chain is built; plugins read `.current` at call time.
  const pendingEditActionsRef = useRef<PendingEditCallbacks>({
    onAccept: () => {},
    onReject: () => {},
    onPreviewsChange: () => {},
    getFocusedCallId: () => null,
    onDecide: () => {},
    getFocusedSentence: () => null,
  });
  // Same bridge, for the selection listener.
  const onSelectionChangeRef = useRef<() => void>(() => {});
  // Whether a rewrite's replacements are drawn in the text (no margin).
  const noMarginRef = useRef(false);
  const phoneRef = useLatest(usePhoneLayout());
  // The review notes' plugin callbacks, bridged like the pending edits'.
  const reviewNotesRef = useRef<{
    onChange: (notes: ReviewNote[]) => void;
    onBadge: (id: string, el: HTMLElement) => void;
  }>({ onChange: () => {}, onBadge: () => {} });

  useEditor(
    (root) =>
      withEditorExtensions(
        Editor.make().config((ctx) => {
          let giveBack = () => {};
          // What is on at its caret, for the format bar.
          let caret: ReturnType<typeof followCaretBlock> | null = null;
          const from = leftAtAll(
            tabId,
            filePathRef.current,
            settingsRef.current.singleTilde,
          );
          configureEditorRoot(
            ctx,
            root,
            initialValue,
            () => tRef.current.editorLabel,
            from,
          );
          ctx
            .get(listenerCtx)
            .mounted((ctx) => {
              const view = ctx.get(editorViewCtx);
              const changed = !!from && from.markdown !== initialValue;
              if (changed) catchUp(ctx, initialValue);
              onMounted(ctx, view.state.doc, changed ? null : from?.source);
              // The keys can go to it the moment it is built: a render
              // later, what was typed meanwhile went nowhere.
              giveBack = registerTabEditor(tabId, "focus", () =>
                takeKeys(view),
              );
              caret = followCaretBlock(tabId, view.dom);
            })
            .drawn(() => caret?.drawn())
            .destroy(() => {
              giveBack();
              caret?.stop();
              liveRef.current = null;
            })
            // Not markdownUpdated: that serializes the whole document, and a
            // save writes only the changed blocks.
            .updated((ctx, doc) => {
              reportedDocRef.current = doc;
              reportDoc(ctx, doc);
              documentChangedForPlugins(
                isActiveRef.current,
                filePathRef.current,
                ctx,
              );
            })
            // Every new selection reaches the detached chat window as a fresh
            // selection chip.
            .selectionUpdated((ctx) => {
              onSelectionChangeRef.current();
              selectionChangedForPlugins(isActiveRef.current, ctx);
            });
        }),
        settingsRef,
        filePathRef,
        {
          onAccept: (callId) => pendingEditActionsRef.current.onAccept(callId),
          onReject: (callId) => pendingEditActionsRef.current.onReject(callId),
          onPreviewsChange: (previews, applied) =>
            pendingEditActionsRef.current.onPreviewsChange(previews, applied),
          getFocusedCallId: () =>
            pendingEditActionsRef.current.getFocusedCallId(),
          onDecide: (callId, index, take) =>
            pendingEditActionsRef.current.onDecide(callId, index, take),
          getFocusedSentence: () =>
            pendingEditActionsRef.current.getFocusedSentence(),
          revisionDisplay: () =>
            effectiveRevisionDisplay(
              settingsRef.current.revisionDisplay,
              !noMarginRef.current,
              phoneRef.current,
            ),
        },
        // A useState setter is stable, so no ref is needed. The unmount
        // clears only if the element going away is still the current one.
        {
          onMount: setQuickAskEl,
          onUnmount: (el) =>
            setQuickAskEl((current) => (current === el ? null : current)),
        },
        tourRef,
        () => tRef.current.imagePasteFailedMessage,
        requestImageName,
        {
          onChange: (notes) => reviewNotesRef.current.onChange(notes),
          onBadge: (id, el) => reviewNotesRef.current.onBadge(id, el),
        },
      ),
    [],
  );

  return {
    pendingEditActionsRef,
    onSelectionChangeRef,
    noMarginRef,
    reviewNotesRef,
  };
}
