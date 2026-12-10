import { useRef, useSyncExternalStore } from "react";
import type { Strings } from "../../platform/i18n/strings";
import { Tooltip } from "../../ui/controls/Tooltip";
import { usePresence } from "../../ui/motion/usePresence";
import { askZoom, onZoom, zoomOf } from "../../ui/zoom/tab-zoom";

/** The document's zoom, beside its count, only while it isn't 100%;
 *  pressed, back to 100%. It fades in and out; the text itself changes
 *  size in one step. */
export function ZoomReadout({ tabId, t }: { tabId: string; t: Strings }) {
  const zoom = useSyncExternalStore(onZoom, () => zoomOf(tabId));
  const presence = usePresence(zoom !== 1);
  // The number it leaves with: back at 100% it fades out as it read.
  const read = useRef(zoom);
  if (zoom !== 1) read.current = zoom;
  if (!presence.mounted) return null;
  const closing = presence.state === "closing";
  return (
    <Tooltip text={t.zoomBackTo100} side="above">
      <button
        ref={presence.ref}
        type="button"
        className="zoom-readout"
        data-state={presence.state}
        inert={closing}
        aria-label={t.zoomBackTo100}
        onClick={() => askZoom(tabId, 1)}
      >
        {Math.round(read.current * 100)}%
      </button>
    </Tooltip>
  );
}
