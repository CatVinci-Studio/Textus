import { useCallback } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorRunner } from "../../editor/useEditorRunner";
import type { useEditorProposals } from "./useEditorProposals";
import {
  cachedDocument,
  readSelection,
  serializeRange,
} from "../../editor/markdown/doc-markdown";
import { selectedTextBlock } from "../../panels/ai/chat/user-message";
import { proposalsFromTurns } from "../../panels/ai/chat/chat-body-types";
import type { useAgentPanel } from "../../panels/ai/chat/panel/agent-panel";
import type { Strings } from "../../platform/i18n/strings";

/**
 * "Illustrate this paragraph": asks Textus AI in General mode for one picture
 * for the selection, else the right-clicked paragraph, else the caret's.
 * Offered only while an image model is set.
 */
export function useIllustrateParagraph({
  run,
  proposals,
  agentPanel,
  t,
}: {
  run: EditorRunner;
  proposals: ReturnType<typeof useEditorProposals>;
  agentPanel: ReturnType<typeof useAgentPanel>;
  t: Strings;
}) {
  const { conversation, requestTargetRef, showProposals } = proposals;
  return useCallback(
    (at?: { x: number; y: number }) => {
      const request = run((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { state } = view;
        const selection = readSelection(ctx, state);
        let markdown = selection.selectionMarkdown;
        let range = selection.range;
        if (!markdown) {
          const clicked = at && view.posAtCoords({ left: at.x, top: at.y });
          const $from = clicked
            ? state.doc.resolve(clicked.pos)
            : state.selection.$from;
          if (
            !$from.parent.isTextblock ||
            $from.parent.textContent.trim() === ""
          )
            return null;
          range = { from: $from.start(), to: $from.end() };
          markdown = serializeRange(ctx, state.doc, range.from, range.to);
        }
        requestTargetRef.current = {
          range,
          selectionMarkdown: markdown,
          cursor: null,
        };
        return { document: cachedDocument(ctx, state.doc), markdown };
      });
      if (!request) return;
      agentPanel.setOpen(true);
      const message = `${selectedTextBlock(request.markdown)}\n\n${t.illustrateParagraphRequest}`;
      void conversation
        .send(request.document, message, [], {
          mode: "write",
          webSearch: false,
        })
        .then((turns) => {
          // For a panel that wasn't mounted yet; adding the same proposal
          // twice is a no-op.
          const found = proposalsFromTurns(turns ?? []);
          if (found.length > 0) showProposals(found);
        });
    },
    [run, requestTargetRef, agentPanel, conversation, showProposals, t],
  );
}
