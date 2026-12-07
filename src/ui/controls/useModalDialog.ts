import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { usePhoneLayout } from "./usePhoneLayout";
import { usePresenceState } from "../motion/usePresence";
import { isImeKey } from "../../platform/utils/ime";
import { onInput } from "../../platform/utils/keys/input-modality";
import { giveFocusBack, noteFocus } from "./focus-return";
import { openModal } from "./modal-stack";

// `summary` is a <details> toggle: without it Settings' folded Advanced
// group can't be reached by Tab - the wrap goes back to the close button.
const FOCUSABLE =
  ':is(button, input, select, textarea, summary, a[href], [tabindex]):not(:disabled):not([tabindex="-1"]):not([type="hidden"])';

/** Shared focus lifecycle for modal dialogs; callers provide role and label.
 *  `refocusEditorOnPhone: false` leaves the phone keyboard down on close.
 *  Inside a Presence, focus goes back as the exit starts. */
export function useModalDialog(
  onClose: () => void,
  enabled = true,
  initialFocusSelector?: string,
  refocusEditorOnPhone = true,
  /** Which request the box shows: a queued one taking its place gets the
   *  focus as a new box would. */
  showing?: unknown,
  /** What the dialog's choice does, run once the focus is back where it
   *  was (a table inserted at the caret given back): nothing the engine
   *  restores late can undo it. */
  then?: { current: (() => void) | null },
) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const phone = usePhoneLayout();
  const presence = usePresenceState();
  const active = enabled && presence === "open";
  // Before the dialog is painted: a key typed as it appears (Vim's ":" then
  // "w") goes into it, not to what had the focus.
  useLayoutEffect(() => {
    if (!active) return;
    const dialog = ref.current;
    if (!dialog) return;
    const previous = noteFocus();
    let first =
      (initialFocusSelector
        ? dialog.querySelector<HTMLElement>(initialFocusSelector)
        : null) ?? dialog.querySelector<HTMLElement>(FOCUSABLE);
    // On a phone a button is pressed, not focused; a text field still takes the
    // focus, since the keyboard coming up is what the dialog asks for.
    if (phone && first && !first.matches("input, textarea")) first = null;
    const target = first ?? dialog;
    target.focus();
    // A dialog opened by a click or a shortcut starts on its button without a
    // ring; the first key pressed brings it back.
    const quiet =
      target === document.activeElement && !target.matches("input, textarea");
    const speak = () => target.removeAttribute("data-quiet-focus");
    const unheard = quiet
      ? onInput((input) => input.kind === "keydown" && speak())
      : () => {};
    if (quiet) {
      target.setAttribute("data-quiet-focus", "");
      target.addEventListener("blur", speak, { once: true });
    }
    const close = openModal(dialog, () => onCloseRef.current());
    return () => {
      close();
      unheard();
      target.removeEventListener("blur", speak);
      speak();
      // On a phone, refocusing the editor brings the keyboard back up, which
      // only the caller knows is wanted.
      const back =
        previous &&
        !previous.el.contains(document.activeElement) &&
        !(phone && !refocusEditorOnPhone && previous.el.isContentEditable);
      if (back) giveFocusBack(previous);
      const chosen = then?.current;
      if (then) then.current = null;
      chosen?.();
    };
  }, [
    active,
    initialFocusSelector,
    phone,
    refocusEditorOnPhone,
    showing,
    then,
  ]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!active) return;
    if (isImeKey(event)) return;
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const elements = Array.from(
      ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
    ).filter(
      (el) =>
        !el.closest('[hidden], [inert], [aria-hidden="true"]') &&
        // A folded <details> still has its controls in the DOM, unrendered:
        // counting one as "last" would stop the wrap after its summary.
        !el.closest("details:not([open]) > :not(summary)") &&
        getComputedStyle(el).display !== "none" &&
        getComputedStyle(el).visibility !== "hidden",
    );
    const first = elements[0];
    const last = elements[elements.length - 1];
    if (!first) {
      event.preventDefault();
      ref.current?.focus();
    } else if (
      event.shiftKey &&
      (document.activeElement === first ||
        document.activeElement === ref.current)
    ) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  return { ref, onKeyDown, tabIndex: -1 };
}
