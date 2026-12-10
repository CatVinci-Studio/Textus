/** Editable text, where the engine's own menu and middle-click paste stay. */
const EDITABLE = "input, textarea, [contenteditable='true']";

/** Linux pastes the last selection where the caret is on any middle
 *  release: a middle click on a tab, which closes it, wrote into the
 *  document then in front. Only one released on text pastes. */
function guardMiddlePaste(): void {
  window.addEventListener("mouseup", (event) => {
    const target = event.target as Element | null;
    if (event.button === 1 && !target?.closest(EDITABLE))
      event.preventDefault();
  });
}

/**
 * Turns off the engine's own right-click menu (text fields take Textus's own,
 * text-field-menu.tsx) in release builds, and in every build its
 * middle-click paste outside text. Its reload and print keys are the key
 * router's (utils/keys/key-router.ts).
 */
export function installWebviewGuards(): void {
  guardMiddlePaste();
  if (import.meta.env.DEV) return;

  window.addEventListener("contextmenu", (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(EDITABLE)) return;
    event.preventDefault();
  });
}
