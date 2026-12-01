import { Overlay } from "../../engine/controls/Overlay";
import { useState } from "react";
import { useModalDialog } from "../../engine/controls/useModalDialog";
import { usePresenceProps } from "../../engine/motion/usePresence";
import "./ImageNameDialog.css";
import { isImeKeydown } from "../../utils/ime";
import { DialogActions } from "../../engine/controls/DialogActions";

export interface ImageNameRequest {
  stem: string;
  extension: string;
  resolve: (stem: string | null) => void;
}

export function ImageNameDialog({
  request,
  title,
  label,
  invalidLabel,
  uploadLabel,
  cancelLabel,
  onClose,
}: {
  request: ImageNameRequest;
  title: string;
  label: string;
  invalidLabel: string;
  uploadLabel: string;
  cancelLabel: string;
  onClose: (stem: string | null) => void;
}) {
  const modal = useModalDialog(() => onClose(null));
  const presence = usePresenceProps<HTMLDivElement>();
  const [stem, setStem] = useState(request.stem);
  const valid = !!stem.trim() && !/[\\/]/.test(stem);

  function submit() {
    if (valid) onClose(stem.trim());
  }

  return (
    <Overlay layer="alert">
      <div
        {...presence}
        className="tx-backdrop image-name-overlay"
        onClick={() => onClose(null)}
      >
        <div
          {...modal}
          className="close-prompt image-name-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            modal.onKeyDown(event);
            if (isImeKeydown(event) || event.nativeEvent.keyCode === 229)
              return;
            if (
              event.key === "Enter" &&
              event.target instanceof HTMLInputElement
            ) {
              event.preventDefault();
              submit();
            }
          }}
        >
          <div className="image-name-title">{title}</div>
          <label className="image-name-field">
            <span>{label}</span>
            <span className="image-name-input-row">
              <input
                className="tx-input"
                aria-label={label}
                value={stem}
                aria-invalid={!valid}
                onChange={(event) => setStem(event.target.value)}
              />
              <span>.{request.extension}</span>
            </span>
          </label>
          {!valid && <div className="image-name-error">{invalidLabel}</div>}
          <DialogActions className="image-name-buttons">
            <button className="tx-button" onClick={() => onClose(null)}>
              {cancelLabel}
            </button>
            <button
              className="tx-button primary image-name-primary"
              disabled={!valid}
              onClick={submit}
            >
              {uploadLabel}
            </button>
          </DialogActions>
        </div>
      </div>
    </Overlay>
  );
}
