/**
 * The document's column through a live pinch (live-pinch.ts): held at the
 * zoom and width the pinch began at, so a frame restyles only the blocks
 * it keeps shown - the zoom itself never reaches the hidden ones: WebKit
 * restyles every child of an element whose zoom or custom properties
 * change, display: none or not (about 3.6 µs a block with the app's
 * styles: 29 ms a frame at 1.8M characters).
 *
 * A kept block of text is zoomed by a paused animation of its own
 * `--content-zoom` and font size (an animation, not a style attribute,
 * which ProseMirror would read as an edit; not a stylesheet, whose
 * change restyles the whole page): laid out the same to the pixel as the
 * column zoomed whole. The size is animated itself, not a variable a
 * rule reads it from: WebKit takes a heading's margins, in its own em,
 * from the size it has without the animation, and they came out the
 * text's - the page moved as a pinch began and again as it landed.
 *
 * A block a zoom only makes bigger, never wraps anew (a formula on its
 * own lines, a diagram, a picture, a plugin's page: HELD_BLOCKS), keeps
 * the zoom the pinch began at, its width held by the window's rule
 * (live-pinch.ts) and its layout contained, and is drawn scaled by one
 * number, its box's height and margins grown to match: a layout
 * mid-pinch lays out the text and the tables, not what is inside these.
 * One that lands within a limit of the screen's (a plugin's block: its
 * share of the window's height, the page's room across) is drawn within
 * it all along.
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
  /** A drawing in it that is never drawn taller than a length on screen,
   *  whatever the zoom (a plugin's page, capped at its share of the
   *  window): the block lands that tall, so it is drawn so. */
  cap?: HeldCap;
  /** Never wider than the page's room, on screen (a block as wide as its
   *  content asks, up to the page's right edge). */
  inRoom?: boolean;
  /** Its left edge from the column's text's. */
  left: number;
  /** Where in it it grows from, across: where it sits in the room the
   *  column leaves it (its left edge for one at the text's left, its
   *  middle for one centred), as the landing lays it out. */
  origin: number;
}

/** A held block's height limit, in the column's px as the pinch began. */
interface HeldCap {
  /** The most its drawing is tall: a length on screen, so not grown. */
  height: number;
  /** What of the block's height isn't the drawing (its border), grown
   *  with the zoom as the rest of the page. */
  around: number;
  /** The drawing is that tall already: it stays, at a smaller zoom too
   *  (the page in it runs longer than it shows). */
  full: boolean;
}

/** The blocks that land no bigger than a limit of the screen's, and where
 *  each limit is read: a plugin's block is as tall as its frame, which
 *  stops at the window's share for it (plugin-code-blocks.css), and one
 *  as wide as its content asks stops at the page's right edge. */
const CAPPED = {
  block: ".plugin-code-block",
  drawing: ".plugin-webview-frame",
  inRoom: "[data-want-width]:not([data-wide])",
  roomless: ".review-notes-on",
} as const;

/** The limits `block` lands within: `height` its own, in the column's px
 *  as the pinch began at zoom `base`; `max` the most its drawing is tall
 *  on screen. */
export function heldLimits(
  block: Element,
  height: number,
  base: number,
  max: number,
): Pick<HeldBox, "cap" | "inRoom"> {
  if (!block.matches(CAPPED.block)) return {};
  const drawing = block.querySelector(CAPPED.drawing);
  // The frame is out of the document's zoom: its height is the screen's.
  const drawn = drawing ? parseFloat(getComputedStyle(drawing).height) : NaN;
  const cap =
    drawn > 0 && Number.isFinite(max)
      ? {
          height: max / base,
          around: Math.max(0, height - drawn / base),
          full: drawn >= max - 0.5,
        }
      : undefined;
  const inRoom =
    block.matches(CAPPED.inRoom) && !block.closest(CAPPED.roomless);
  return { cap, inRoom };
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
 *  much: laid out, what is around it is where it would be. Within its
 *  limits (`room`: the page's across, in the column's px as the pinch
 *  began): the box it lands in, the drawing past it cut off as the
 *  landing's own scroller cuts it - or the landing would shrink the box
 *  back, and move all below it. */
function heldFrame(box: HeldBox, scale: number, room: number): Keyframe {
  const grown = box.height * scale;
  const limit = box.cap ? box.cap.height + box.cap.around * scale : Infinity;
  const tall = box.cap?.full ? limit : Math.min(grown, limit);
  const wide = box.inRoom
    ? Math.min(box.width * scale, room)
    : box.width * scale;
  // Cut in the block's own px, before its scale.
  const right = Math.max(0, box.width - wide / scale);
  const bottom = tall < grown - 0.5 ? tall - tall / scale : 0;
  // No variable among them: WebKit drops an animated bottom margin from
  // an element that has one animated too.
  return {
    transform: `scale(${scale})`,
    height: `${tall}px`,
    marginTop: `${box.marginTop * scale}px`,
    marginBottom: `${box.marginBottom * scale}px`,
    clipPath:
      right > 0.5 || bottom > 0 ? `inset(0 ${right}px ${bottom}px 0)` : "none",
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
  let room = Infinity;
  const frameOf = (entry: Omit<Kept, "animation">): Keyframe =>
    entry.held
      ? heldFrame(entry.held, scale, room)
      : {
          "--content-zoom": String(zoom),
          // Its own size as the pinch began (a heading's too) times the
          // type's growth, in the column's em.
          fontSize: `${entry.size * type}em`,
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
     *  `heldScale` times theirs, within `pageRoom` across (the column's
     *  px as the pinch began). */
    zoom(zoomed: number, grown: number, heldScale: number, pageRoom: number) {
      zoom = zoomed;
      type = grown;
      scale = heldScale;
      room = pageRoom;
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
