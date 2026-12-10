import "./layers.css";

/**
 * What stacks over the window, in a fixed order: one mount point on
 * <body> for each layer, after the app's own root, each its own stacking
 * context. A surface drawn in a layer is over every layer before it and
 * over the whole app - the order of these elements decides, not a ladder
 * of z-index numbers each surface picks (Chromium 105 has no `popover` or
 * top layer to do it). The app's root is isolated (app-shell.css): what
 * stacks inside it (the bar, the sidebar, a lifted island) stays inside.
 */
export const LAYERS = [
  // A page over the whole app: the phone's documents list.
  "page",
  // The islands' numbers over the documents.
  "marks",
  // Notes and corner cards.
  "toast",
  // Menus opened from the window (a menu from a dialog is drawn in it).
  "menu",
  // Dialogs that take the window: Settings as a sheet, a table's size.
  "modal",
  // Dialogs that answer at once: a question, the command palette.
  "alert",
  // A phone's sheet from the bottom.
  "sheet",
  // What points at a control: tooltips, a select's list, a drag's copy.
  "select",
  // The window's resize edges and outline, over everything.
  "edges",
] as const;

export type Layer = (typeof LAYERS)[number];

let roots: Map<Layer, HTMLElement> | null = null;

/** Layer `layer`'s mount point; all are made, in order, on first use
 *  (and again if the page's body was emptied, as a test does). */
export function layerRoot(layer: Layer): HTMLElement {
  if (!roots?.get(layer)?.isConnected) {
    roots = new Map();
    for (const name of LAYERS) {
      const root = document.createElement("div");
      root.className = "overlay-layer";
      root.dataset.layer = name;
      document.body.append(root);
      roots.set(name, root);
    }
  }
  return roots.get(layer)!;
}

/** The layer a node is drawn in, or null for the app's own. */
export function layerOf(node: Element): Layer | null {
  return (
    (node.closest<HTMLElement>(".overlay-layer")?.dataset.layer as Layer) ??
    null
  );
}
