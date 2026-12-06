import { useCallback } from "react";
import { useInstance } from "@milkdown/react";
import type { Ctx } from "@milkdown/kit/ctx";

/** Runs a function against the editor Ctx; undefined while still loading,
 *  and between one editor going and the next being made. */
export type EditorRunner = <T>(fn: (ctx: Ctx) => T) => T | undefined;

/**
 * The single way this app touches the editor imperatively: menu items,
 * shortcuts and popovers are plain functions over the Ctx, composed on this
 * runner.
 */
export function useEditorRunner(): EditorRunner {
  const [loading, getEditor] = useInstance();
  return useCallback(
    <T>(fn: (ctx: Ctx) => T): T | undefined =>
      // No editor while "loaded": the one before was destroyed (its
      // document's editor is being made again) and the flag hasn't turned
      // yet. A render in that gap crashed the window (#926).
      loading ? undefined : getEditor()?.action(fn),
    [loading, getEditor],
  );
}
