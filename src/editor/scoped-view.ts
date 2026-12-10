import { LayerMark } from "./layers/layers";
import type { EditorState, PluginView } from "@milkdown/kit/prose/state";
import { Decoration, type EditorView } from "@milkdown/kit/prose/view";
import { Scope } from "../platform/utils/scope";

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

type WidgetSpec = Parameters<typeof Decoration.widget>[2] & {
  destroy?: (node: Node) => void;
};

const widgetScopes = new WeakMap<Node, Scope>();

/**
 * A widget decoration whose DOM owns a scope (utils/scope.ts): what it
 * sets up through `make`'s scope (watched as it nears the screen, held
 * sizes) is taken down as ProseMirror destroys the widget, always - no
 * widget remembers its own `destroy` for each thing it started.
 */
export function scopedWidget(
  pos: number,
  make: (
    view: EditorView,
    getPos: () => number | undefined,
    scope: Scope,
  ) => Node,
  spec: WidgetSpec = {},
): Decoration {
  return Decoration.widget(
    pos,
    (view, getPos) => {
      const scope = new Scope("widget");
      const dom = make(view, getPos, scope);
      widgetScopes.set(dom, scope);
      return dom;
    },
    {
      ...spec,
      destroy: (node: Node) => {
        widgetScopes.get(node)?.dispose();
        widgetScopes.delete(node);
        spec.destroy?.(node);
      },
    },
  );
}

/** scopedWidget as a layer's mark. */
export function scopedWidgetMark(
  ...args: Parameters<typeof scopedWidget>
): LayerMark {
  return new LayerMark(scopedWidget(...args));
}
