import { readerActs } from "../../platform/utils/keys/input-modality";

/**
 * The reader's own inputs that move or aim a page, counted: what ends a
 * guard against the engine's scroll (scroll-owner.ts) and a glide. Heard
 * by the window's one input hub (utils/keys/input-modality.ts); a
 * modifier held alone is not one.
 */
export function userInputs(): number {
  return readerActs();
}
