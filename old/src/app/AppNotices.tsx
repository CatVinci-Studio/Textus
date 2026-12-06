import { IconButton } from "../engine/controls/IconButton";
import { CloseIcon } from "../engine/controls/icons";
import { CornerToast } from "../engine/controls/CornerToast";
import type { Strings } from "../i18n/strings";

/** Zen mode's way out while it is on: a quiet × at the top right (Esc
 *  doesn't leave it - Esc closes what is open in the text). */
export function ZenExit({ onExit, t }: { onExit: () => void; t: Strings }) {
  return (
    <IconButton label={t.zenExitButton} onClick={onExit} className="zen-exit">
      <CloseIcon />
    </IconButton>
  );
}

/** Says that drafts from an earlier session were brought back. */
export function DraftRestoredToast({
  count,
  onDismiss,
  t,
}: {
  count: number;
  onDismiss: () => void;
  t: Strings;
}) {
  return (
    <CornerToast
      show={count > 0}
      name="draft-restored-toast"
      line={t.draftRestoredMessage}
      actions={[{ label: t.draftRestoredDismiss, onSelect: onDismiss }]}
    />
  );
}
