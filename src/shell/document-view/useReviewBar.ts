import { useEffect, useRef, useState } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { useLatest } from "../../platform/utils/hooks/useLatest";
import { bindKeys } from "../../platform/utils/keys/key-router";
import type { EditorRunner } from "../../editor/useEditorRunner";
import { revealPosition } from "../../editor/reveal-position";
import type { PendingEdits } from "./useEditorProposals";
import type { AgentPanelFrame } from "../../panels/ai/chat/panel/agent-panel";

/** The elements round this editor its surfaces attach to: the pane the
 *  review bar floats over, and the scroller the margin lines up with. */
export function useEditorPane() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [paneEl, setPaneEl] = useState<HTMLElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const [contentEl, setContentEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // The document's own place: its tab's view (the bars centred on it,
    // not on the AI's beside it).
    setPaneEl(rootRef.current?.closest<HTMLElement>("[data-tab-id]") ?? null);
    setScrollEl(
      (rootRef.current?.closest(".editor-scroll") as HTMLElement | null) ??
        null,
    );
    setContentEl(
      (rootRef.current?.closest(".editor-content") as HTMLElement | null) ??
        null,
    );
  }, []);
  return { rootRef, paneEl, scrollEl, contentEl };
}

/** The review bar floats over the pane while there is anything to decide,
 *  except while Quick Ask is open, or on a phone under the AI sheet. */
export function useReviewBar({
  run,
  pendingEdits,
  isActive,
  phone,
  quickAskVisible,
  panelShown,
  agentPanel,
}: {
  run: EditorRunner;
  pendingEdits: PendingEdits;
  isActive: boolean;
  phone: boolean;
  quickAskVisible: boolean;
  panelShown: boolean;
  agentPanel: AgentPanelFrame;
}) {
  const reviewBarShown =
    isActive &&
    pendingEdits.reviewed.length > 0 &&
    !quickAskVisible &&
    !(phone && panelShown);
  // On a phone, arriving edits fold the AI sheet away and scroll to the
  // first of them.
  const hadDecidable = useRef(false);
  const decidable = pendingEdits.decidable.length;
  const now = useLatest({ pendingEdits, phone, panelShown, isActive });
  useEffect(() => {
    const { pendingEdits, phone, panelShown, isActive } = now.current;
    const has = decidable > 0;
    if (has && !hadDecidable.current && phone && panelShown && isActive) {
      agentPanel.setOpen(false);
      const first = pendingEdits.reviewStops[0];
      if (first) {
        pendingEdits.pointReview(first.callId, first.index);
        run((ctx) => revealPosition(ctx.get(editorViewCtx), first.from));
      }
    }
    hadDecidable.current = has;
  }, [decidable, now, agentPanel, run]);

  /** ‹ / › in the review bar; F7 / Shift+F7 (`caret`) also put the caret
   *  at the change, where Ctrl/⌘ + Enter or Backspace decide it. */
  function stepReview(delta: 1 | -1, { caret = false } = {}) {
    const stop = pendingEdits.stepReview(delta);
    if (!stop) return;
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      if (caret) {
        const at = Math.min(stop.from, view.state.doc.content.size);
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.near(view.state.doc.resolve(at)),
          ),
        );
        view.focus();
      }
      revealPosition(view, stop.from);
    });
  }

  // F7 and Shift+F7 step through the changes from anywhere in the window:
  // window bindings while there are changes, so a dialog over the window
  // (a scope owning its keys) has them, not the review.
  const stepRef = useLatest(stepReview);
  const stops = pendingEdits.reviewStops.length;
  useEffect(() => {
    if (!isActive || stops === 0) return;
    return bindKeys(
      (
        [
          ["f7", 1],
          ["shift+f7", -1],
        ] as const
      ).map(([combo, by]) => ({
        name: `review:${combo}`,
        test: (press) => press.combo === combo,
        run: () => stepRef.current(by, { caret: true }),
      })),
    );
  }, [isActive, stops, stepRef]);

  // A card's sentence or "Show in text": point the review bar there and
  // bring it into view.
  function revealProposal(callId: string, index: number) {
    const stop = pendingEdits.pointReview(callId, index);
    if (!stop) return;
    run((ctx) => revealPosition(ctx.get(editorViewCtx), stop.from));
  }

  return { reviewBarShown, stepReview, revealProposal };
}
