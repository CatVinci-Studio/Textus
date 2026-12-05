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
  /** The width its content asks, in the document's px, when it is that
   *  wide or as wide as the page's room, whichever is less (a plugin's
   *  block as wide as its table): its width follows the room, laid out
   *  each frame as the landing lays it out. */
  asks?: number;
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
  /** The drawing's own height with no limit on it. */
  whole: number;
  /** What of the block's height isn't the drawing (its border), grown
   *  with the zoom as the rest of the page. */
  around: number;
}

/** The blocks that land no bigger than a limit of the screen's, and where
 *  each limit is read: a plugin's block is as tall as its frame, which
 *  stops at the window's share for it (plugin-code-blocks.css), and one
 *  as wide as its content asks stops at the page's right edge. */
const CAPPED = {
  block: ".plugin-code-block",
  drawing: ".plugin-webview-frame",
  whole: "--frame-h",
  wholeZoom: "--frame-zoom",
  inRoom: "[data-want-width]:not([data-wide])",
  asks: "--frame-want",
  border: 2,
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
): Pick<HeldBox, "cap" | "asks"> {
  if (!(block instanceof HTMLElement) || !block.matches(CAPPED.block))
    return {};
  const drawing = block.querySelector(CAPPED.drawing);
  const sized = drawing?.parentElement?.style;
  // The frame is out of the document's zoom: its height is the screen's.
  const drawn = drawing ? parseFloat(getComputedStyle(drawing).height) : NaN;
  const whole =
    (parseFloat(sized?.getPropertyValue(CAPPED.whole) ?? "") * base) /
    (parseFloat(sized?.getPropertyValue(CAPPED.wholeZoom) ?? "") || 1);
  const cap =
    drawn > 0 && whole > 0 && Number.isFinite(max)
      ? {
          height: max / base,
          whole: whole / base,
          around: Math.max(0, height - drawn / base),
        }
      : undefined;
  const asks =
    block.matches(CAPPED.inRoom) && !block.closest(CAPPED.roomless)
      ? parseFloat(block.style.getPropertyValue(CAPPED.asks)) + CAPPED.border
      : NaN;
  return { cap, asks: asks > 0 ? asks : undefined };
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
export function heldRule({ width, left, origin, asks }: HeldBox): string {
  return [
    // One whose width follows the page's room has it from its frame.
    asks === undefined && `width: ${width}px`,
    "box-sizing: border-box",
    // Where it was: the column is held at the width the pinch began at.
    `margin-left: ${left}px`,
    "margin-right: 0",
    // Not paint: drawn scaled, it overflows its box.
    "contain: size layout style",
    `transform-origin: ${origin}px 0`,
  ]
    .filter(Boolean)
    .map((rule) => `${rule} !important;`)
    .join(" ");
}

/** A held block drawn `scale` times its size, its box and margins as
 *  much: laid out, what is around it is where it would be. Within its
 *  limits, as it lands (or the landing would shrink it back, and move
 *  all below it): no taller on screen than its drawing's limit, what is
 *  past it cut off as the landing's own scroller cuts it; and one as
 *  wide as its content asks no wider than the page's `room` (the
 *  column's px as the pinch began), its page laid out at that width. */
function heldFrame(box: HeldBox, scale: number, room: number): Keyframe {
  const grown = box.height * scale;
  const tall = box.cap
    ? Math.min(box.cap.whole * scale, box.cap.height) + box.cap.around * scale
    : grown;
  // Cut in the block's own px, before its scale.
  const cut = tall < grown - 0.5 ? tall - tall / scale : 0;
  // No variable among them: WebKit drops an animated bottom margin from
  // an element that has one animated too.
  return {
    transform: `scale(${scale})`,
    height: `${tall}px`,
    marginTop: `${box.marginTop * scale}px`,
    marginBottom: `${box.marginBottom * scale}px`,
    clipPath: cut > 0 ? `inset(0 0 ${cut}px 0)` : "none",
    ...(box.asks === undefined
      ? {}
      : { width: `${Math.min(box.asks, room / scale)}px` }),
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
 *  shown zoomed one by one; `pageRoom` the page's room across as it
 *  begins, in the column's px. */
export function holdColumn(
  column: HTMLElement,
  base: number,
  pageRoom: number,
) {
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
  let room = pageRoom;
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
