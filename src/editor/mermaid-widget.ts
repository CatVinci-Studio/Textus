import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { zoomButton } from "./diagram-zoom";
import { addBlockFold } from "./fold/block-fold";
import { currentStrings } from "../platform/i18n/current";
import { drawWhileNear } from "./lazy/draw-when-visible";
import type { Scope } from "../platform/utils/scope";
import { keepReadable } from "./mermaid-blocks";

/**
 * A drawn diagram under its hidden source: the block that folds to a line,
 * the drawing's box (scrolling a wide one) with its zoom button, drawn only
 * near the screen. A click puts the caret back in the source.
 */
export function diagramWidget(
  view: EditorView,
  getPos: () => number | undefined,
  scope: Scope,
  svg: string,
  at: {
    /** What its fold is kept under. */
    fold: string;
    /** The diagram's source: a strip keeps its scale, the rest fits. */
    source: string;
    /** Told as it comes near the screen and goes far from it. */
    near: (yes: boolean) => void;
  },
): HTMLElement {
  // The block, which folds to a line; the drawing's box inside it
  // scrolls a wide diagram without cutting off the fold's caret.
  const block = document.createElement("div");
  block.className = "mermaid-block";
  const container = document.createElement("div");
  // A fence's box, as in Typora: a theme's rule for code boxes
  // (.md-fences) dresses the drawing alike.
  container.className = "mermaid-preview md-fences";
  block.append(container);
  addBlockFold(block, currentStrings().diagramViewerLabel, at.fold);
  // A drawing is hundreds of elements: kept only within a few
  // screens, its box's size held when let go.
  let zoom: HTMLButtonElement | undefined;
  // The box emptied is the one held: its margins and padding stay.
  drawWhileNear(
    container,
    scope,
    view.dom,
    () => {
      container.innerHTML = svg;
      keepReadable(container, at.source);
      // On the block, not the box that scrolls: it stays at the corner
      // while a wide drawing slides under it.
      zoom = zoomButton(container);
      block.append(zoom);
      at.near(true);
    },
    () => {
      container.replaceChildren();
      zoom?.remove();
      at.near(false);
    },
    true,
  );
  scope.add(() => at.near(false));
  container.addEventListener("mousedown", (event) => {
    event.preventDefault();
    // The widget's DOM outlives edits above it, so where its block starts is
    // asked now.
    const end = getPos();
    if (end === undefined) return;
    const block = view.state.doc.resolve(end).nodeBefore;
    if (block?.type.name !== "code_block") return;
    const tr = view.state.tr.setSelection(
      TextSelection.create(view.state.doc, end - block.nodeSize + 1),
    );
    view.dispatch(tr);
    view.focus();
  });
  return block;
}

/** Where a diagram not drawn yet will stand, under its source: watched
 *  as the drawn ones are, so a pass draws it once it comes near. */
export function waitingWidget(
  view: EditorView,
  scope: Scope,
  near: (yes: boolean) => void,
): HTMLElement {
  const box = document.createElement("div");
  box.className = "mermaid-waiting";
  box.contentEditable = "false";
  drawWhileNear(
    box,
    scope,
    view.dom,
    () => near(true),
    () => near(false),
  );
  scope.add(() => near(false));
  return box;
}

/** Under a diagram that couldn't be drawn, its source still showing: why,
 *  in the renderer's words (#775). */
export function diagramErrorWidget(why: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "diagram-error";
  box.contentEditable = "false";
  box.setAttribute("role", "note");
  const title = document.createElement("div");
  title.className = "diagram-error-title";
  title.textContent = currentStrings().diagramError;
  const detail = document.createElement("pre");
  detail.className = "diagram-error-detail";
  detail.textContent = why;
  box.append(title);
  if (why) box.append(detail);
  return box;
}
