import { createSubscribers } from "../store";

/**
 * How the user last reached the window: a key or a pointer, or nothing yet
 * (what comes before - a webview's or an editor's own focus at start - was
 * no one's). One store, fed by the key router's listeners (key-router.ts),
 * read by whatever follows the keyboard: a tab brought to the front shows
 * the keyboard's ring when a key brought it, and the islands' numbers hold
 * on a key held alone.
 */

export type Modality = "key" | "pointer" | null;

/** What the window heard: a key down or up, a pointer pressed, the window
 *  left (its keys let go unseen). */
export type InputHeard =
  | { kind: "keydown" | "keyup"; event: KeyboardEvent }
  | { kind: "pointer" }
  | { kind: "left" };

let last: Modality = null;
const heard = createSubscribers<[InputHeard]>();

/** The last input's kind; null before the user has pressed or pointed. */
export function lastInput(): Modality {
  return last;
}

/** Listens to every input as the router hears it; returns the stop. */
export const onInput = heard.subscribe;

/** The router's listeners report here, first thing, every input. */
export function noteInput(input: InputHeard): void {
  if (input.kind === "keydown") last = "key";
  else if (input.kind === "pointer") last = "pointer";
  heard.publish(input);
}

export function resetInputModalityForTests(): void {
  last = null;
}
