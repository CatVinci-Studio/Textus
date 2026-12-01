import type { EditorState, PluginView } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { Scope } from "../utils/scope";

/** What a scoped plugin view does as its editor changes. */
interface ScopedView {
  update?(view: EditorView, prev: EditorState): void;
}

/**
 * A ProseMirror plugin view whose listeners, observers and timers belong to
 * a scope of its own (utils/scope.ts), taken down with the view: `make`
 * sets them up through the scope and returns only what it does on update,
 * so no view pairs its own adds and removes. A plugin spec's `view`.
 */
export function scopedView(
  name: string,
  make: (view: EditorView, scope: Scope) => ScopedView | void,
): (view: EditorView) => PluginView {
  return (view) => {
    const scope = new Scope(name);
    const made = make(view, scope) ?? {};
    return {
      update: made.update && ((next, prev) => made.update!(next, prev)),
      destroy: () => scope.dispose(),
    };
  };
}
