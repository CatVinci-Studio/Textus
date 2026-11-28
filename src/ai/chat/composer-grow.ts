import { measure, play } from "../../engine/motion/flip";

/**
 * The composer fitted to its text (`fit`) a line taller or shorter, shown
 * growing with it: its bar glides from where its top was to where it is,
 * on `translate` over --dur-fast, over the conversation's foot. Fitted at
 * once, its top jumped a line. The conversation keeps its scroll: the
 * turns the reader sees don't move.
 */
export function growComposer(
  input: HTMLTextAreaElement,
  fit: (el: HTMLTextAreaElement) => void,
): void {
  const bar = input.closest<HTMLElement>(".inline-chat-bar");
  const before = bar ? measure([bar]) : null;
  const was = input.offsetHeight;
  fit(input);
  if (input.offsetHeight === was || !before) return;
  play(before, {
    duration: "--dur-fast",
    easing: "--ease-out",
    onTranslate: true,
  });
}
