import { useSyncExternalStore } from "react";
import type { Strings } from "../../platform/i18n/strings";
import { Tooltip } from "../../ui/controls/Tooltip";
import { askZoom, onZoom, zoomOf } from "../../ui/zoom/tab-zoom";

/** The document's zoom, beside its count, only while it isn't 100%;
 *  pressed, back to 100%. */
export function ZoomReadout({ tabId, t }: { tabId: string; t: Strings }) {
  const zoom = useSyncExternalStore(onZoom, () => zoomOf(tabId));
  if (zoom === 1) return null;
  return (
    <Tooltip text={t.zoomBackTo100} side="above">
      <button
        type="button"
        className="zoom-readout"
        aria-label={t.zoomBackTo100}
        onClick={() => askZoom(tabId, 1)}
      >
        {Math.round(zoom * 100)}%
      </button>
    </Tooltip>
  );
}
