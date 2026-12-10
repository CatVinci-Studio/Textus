import { useCallback, useEffect, useRef } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorRunner } from "../useEditorRunner";
import { useWindowEvent } from "../../platform/utils/hooks/useWindowEvent";
import { ZEN_MODE_EVENT } from "../../platform/utils/events";

/** The window in zen, its focus dimming all but the caret's block. */
const zenShown = () => document.documentElement.classList.contains("zen");

/** Typewriter and zen focus are drawn from editor state, but toggled from
 *  outside it: an empty transaction makes their plugins recompute (centre
 *  now, dim now) instead of waiting for the next keystroke. */
export function useFocusModeRefresh(
  run: EditorRunner,
  isActive: boolean,
  typewriterMode: boolean,
) {
  const refreshEditor = useCallback(
    () =>
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.setMeta("textus-refresh", true));
      }),
    [run],
  );
  // Only while one of them draws: an empty transaction otherwise updates
  // every plugin view of a long document for nothing, at each click from
  // one island of a split into the other.
  const shown = useRef(typewriterMode);
  useEffect(() => {
    if (!isActive) return;
    const toggled = shown.current !== typewriterMode;
    shown.current = typewriterMode;
    if (toggled || typewriterMode || zenShown()) refreshEditor();
  }, [typewriterMode, isActive, refreshEditor]);
  useWindowEvent(ZEN_MODE_EVENT, () => {
    if (isActive) refreshEditor();
  });
}
