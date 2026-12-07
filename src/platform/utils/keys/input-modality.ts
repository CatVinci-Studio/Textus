import { createSubscribers } from "../store";

/**
 * The window's one input hub: what the user did to the window, heard once,
 * first, in the capture phase on the window - before any handler of the
 * same event starts something that waits for the next one. Read by what
 * follows the keyboard (a tab brought to the front shows the keyboard's
 * ring when a key brought it, the islands' numbers hold on a key held
 * alone) and by what a reader's own input ends (a guard against the
 * engine's scroll, a glide: engine/scroll/user-input.ts).
 *
 * The key router (key-router.ts) installs it before its own listeners, so
 * a key is heard here before it is routed.
 */

export type Modality = "key" | "pointer" | null;

/** What the window heard: a key down or up, a pointer pressed, a wheel or
 *  a finger on the glass, the window left (its keys let go unseen). */
export type InputHeard =
  | { kind: "keydown" | "keyup"; event: KeyboardEvent }
  | { kind: "pointer"; event: PointerEvent }
  | { kind: "wheel"; event: WheelEvent }
  | { kind: "touch"; event: TouchEvent }
  | { kind: "left" };

let last: Modality = null;
let acts = 0;
const heard = createSubscribers<[InputHeard]>();

/** The last input's kind; null before the user has pressed or pointed. */
export function lastInput(): Modality {
  return last;
}

/** Listens to every input as the window hears it; returns the stop. */
export function onInput(listener: (input: InputHeard) => void): () => void {
  listenToInput();
  return heard.subscribe(listener);
}

/** A key that only modifies (⌘ held for the islands' numbers) moves and
 *  aims nothing: the reader hasn't acted yet. */
const MODIFIERS = new Set(["Meta", "Control", "Alt", "Shift", "AltGraph"]);

/** How many times the reader has acted on a page: a key (not a modifier
 *  alone), a pointer pressed, a wheel, a touch. */
export function readerActs(): number {
  listenToInput();
  return acts;
}

function note(input: InputHeard): void {
  if (input.kind === "keydown") last = "key";
  else if (input.kind === "pointer") last = "pointer";
  if (
    input.kind !== "left" &&
    input.kind !== "keyup" &&
    !(input.kind === "keydown" && MODIFIERS.has(input.event.key))
  )
    acts++;
  heard.publish(input);
}

let listening = false;

/** The hub's listeners on the window, once. */
export function listenToInput(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const on = <K extends keyof WindowEventMap>(
    type: K,
    report: (event: WindowEventMap[K]) => InputHeard,
  ) =>
    window.addEventListener(type, (event) => note(report(event)), {
      capture: true,
      passive: true,
    });
  on("keydown", (event) => ({ kind: "keydown", event }));
  on("keyup", (event) => ({ kind: "keyup", event }));
  on("pointerdown", (event) => ({ kind: "pointer", event }));
  on("wheel", (event) => ({ kind: "wheel", event }));
  on("touchstart", (event) => ({ kind: "touch", event }));
  window.addEventListener("blur", () => note({ kind: "left" }));
}

export function resetInputModalityForTests(): void {
  last = null;
}
