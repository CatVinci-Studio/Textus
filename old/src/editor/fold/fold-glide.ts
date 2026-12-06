import { flip } from "../../engine/motion/flip";
import { movingBlocks } from "../blocks/block-lift";

/** What an editor draws beside its blocks that a fold must glide with
 *  them: its folded headings' marks (heading-fold-marks.ts). */
interface Riders {
  /** The ones drawn now. */
  shown(): HTMLElement[];
  /** Laid out at once, for the new places to be read. */
  drawNow(): void;
}

/** Each editor's riders, by its root (`view.dom`): a drawn block's fold
 *  knows only its element. */
const riders = new WeakMap<Element, Riders>();

/** `editor`'s riders, from now until the returned stop. */
export function rideWithFolds(editor: Element, these: Riders): () => void {
  riders.set(editor, these);
  return () => {
    if (riders.get(editor) === these) riders.delete(editor);
  };
}

/**
 * A fold in `editor` (a heading's or a drawn block's): `change` made with
 * the blocks below gliding into their new places, and what rides beside
 * them laid out with the change and gliding along. Placed a frame later, a
 * folded heading's mark jumped ahead of its heading; after a drawn block's
 * fold, which is no transaction and may leave the editor's size as it was,
 * it was never placed again at all. `arrived`: blocks the change brings in
 * (play's).
 */
export function glideFold(
  editor: Element,
  change: () => void,
  arrived?: () => Iterable<Element>,
): void {
  const along = riders.get(editor);
  flip(
    [
      ...movingBlocks({ dom: editor as HTMLElement }),
      ...(along?.shown() ?? []),
    ],
    () => {
      change();
      along?.drawNow();
    },
    { duration: "--dur-base", easing: "--ease-out", arrived },
  );
}
