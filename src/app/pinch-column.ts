/**
 * The document's column through a live pinch (live-pinch.ts): held at the
 * zoom and width the pinch began at, so a frame restyles only the blocks
 * it keeps shown - the zoom itself never reaches the hidden ones: WebKit
 * restyles every child of an element whose zoom or custom properties
 * change, display: none or not (about 3.6 µs a block with the app's
 * styles: 29 ms a frame at 1.8M characters).
 *
 * A kept block of text is zoomed by a paused animation of its own
 * `--content-zoom` and `--pinch-size` (an animation, not a style
 * attribute, which ProseMirror would read as an edit; not a stylesheet,
 * whose change restyles the whole page): laid out the same to the pixel
 * as the column zoomed whole.
 *
 * A block a zoom only makes bigger, never wraps anew (a formula on its
 * own lines, a diagram, a picture, a plugin's page: HELD_BLOCKS), keeps
 * the zoom the pinch began at, its width held by the window's rule
 * (live-pinch.ts) and its layout contained, and is drawn scaled by one
 * number, its box's height and margins grown to match: a layout mid-pinch lays out the text and
 * the tables, not what is inside these.
 */

/** The blocks held at their size through a pinch, once drawn in full. */
const HELD_BLOCKS =
  ".math-block-rendered, .mermaid-preview, .image-paragraph, .plugin-code-block";
/** What is still to be drawn or loaded in a block, which would change its
 *  size: a block with any is laid out as text. */
const PENDING = "[data-draw-pending], .lazy-block";

/** Whether `block` is held at its size through a pinch. */
export function heldBlock(block: Element): boolean {
  return (
    block.matches(HELD_BLOCKS) &&
    !block.matches(PENDING) &&
    !block.querySelector(PENDING) &&
    Array.from(block.querySelectorAll("img")).every((img) => img.complete)
  );
}

/** A held block's box as the pinch began, in the column's own px. */
export interface HeldBox {
  width: number;
  height: number;
  marginTop: number;
  marginBottom: number;
  /** Its left edge from the column's text's. */
  left: number;
  /** Where in it it grows from, across: where it sits in the room the
   *  column leaves it (its left edge for one at the text's left, its
   *  middle for one centred), as the landing lays it out. */
  origin: number;
}

/** `HeldBox`'s place across, from its left edge and width and the
 *  column's text width, all in the column's px. */
export function heldPlace(
  left: number,
  width: number,
  column: number,
): { left: number; origin: number } {
  const room = column - width;
  const share = room > 1 ? Math.min(1, Math.max(0, left / room)) : 0;
  return { left, origin: share * width };
}

/** What the column's zoom and width derive, held as the pinch began (the
 *  frame's values carried on the column, editor-column.css): a width
 *  told mid-pinch (column-type.ts) would size the whole document's type
 *  anew, every block restyled, hidden or not. */
const CARRIED = {
  "--gutter": "--pinch-gutter",
  "--doc-col-w": "--pinch-col-w",
} as const;

/** The CSS a held block's width is held by, as a rule's body: set with
 *  the window, as it never changes in a frame. */
export function heldRule({ width, left, origin }: HeldBox): string {
  return [
    `width: ${width}px`,
    "box-sizing: border-box",
    // Where it was: the column is held at the width the pinch began at.
    `margin-left: ${left}px`,
    "margin-right: 0",
    // Not paint: drawn scaled, it overflows its box.
    "contain: size layout style",
    `transform-origin: ${origin}px 0`,
  ]
    .map((rule) => `${rule} !important;`)
    .join(" ");
}

/** A held block drawn `scale` times its size, its box and margins as
 *  much: laid out, what is around it is where it would be. */
function heldFrame(box: HeldBox, scale: number, size: number): Keyframe {
  return {
    "--pinch-size": String(size),
    transform: `scale(${scale})`,
    height: `${box.height * scale}px`,
    marginTop: `${box.marginTop * scale}px`,
    marginBottom: `${box.marginBottom * scale}px`,
  };
}

/** What a pinch read of the blocks before it began (live-pinch.ts). */
export interface Measured {
  /** Each block's type, in the column's em: a heading's own size, which
   *  the one rule for every block (editor-column.css) would override. */
  sizes: ReadonlyMap<Element, number>;
  /** The blocks held at their size, by their box. */
  held: ReadonlyMap<Element, HeldBox>;
}

interface Kept {
  animation: Animation;
  size: number;
  held?: HeldBox;
}

/** `column` (`.milkdown`) held at `base` for a pinch, the blocks it keeps
 *  shown zoomed one by one. */
export function holdColumn(column: HTMLElement, base: number) {
  const frame = column.closest<HTMLElement>("[data-frame-column]");
  const style = getComputedStyle(frame ?? column);
  for (const [name, held] of Object.entries(CARRIED))
    column.style.setProperty(held, style.getPropertyValue(name));
  column.style.setProperty("--pinch-zoom", String(base));
  column.setAttribute("data-live-pinch", "");
  let kept: Kept[] = [];
  let zoom = base;
  let type = 1;
  let scale = 1;
  const frameOf = (entry: Omit<Kept, "animation">): Keyframe =>
    entry.held
      ? heldFrame(entry.held, scale, entry.size)
      : {
          "--content-zoom": String(zoom),
          "--pinch-size": String(entry.size * type),
        };
  const stop = () => {
    for (const { animation } of kept) animation.cancel();
    kept = [];
  };
  return {
    /** Blocks `first` to `last` shown, as `measured` (a block made anew
     *  mid-pinch: the text's size). */
    keep(blocks: HTMLElement, first: number, last: number, measured: Measured) {
      stop();
      for (let i = first; i <= last; i++) {
        const block = blocks.children[i]!;
        const entry = {
          size: measured.sizes.get(block) ?? 1,
          held: measured.held.get(block),
        };
        const keyframe = frameOf(entry);
        const animation = block.animate([keyframe, keyframe], {
          fill: "both",
          duration: 1,
          id: "live-pinch",
        });
        animation.pause();
        kept.push({ ...entry, animation });
      }
    },
    /** The text laid out at `zoomed`, its type `grown` times the size it
     *  had (the column's width gives it), the held blocks drawn
     *  `heldScale` times theirs. */
    zoom(zoomed: number, grown: number, heldScale: number) {
      zoom = zoomed;
      type = grown;
      scale = heldScale;
      for (const entry of kept) {
        const keyframe = frameOf(entry);
        (entry.animation.effect as KeyframeEffect).setKeyframes([
          keyframe,
          keyframe,
        ]);
      }
    },
    drop() {
      stop();
      column.removeAttribute("data-live-pinch");
      for (const held of ["--pinch-zoom", ...Object.values(CARRIED)])
        column.style.removeProperty(held);
    },
  };
}
