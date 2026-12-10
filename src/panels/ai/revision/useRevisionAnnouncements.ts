import { fill } from "../../../platform/i18n/fill";
import { useEffect, useRef } from "react";
import type { Strings } from "../../../platform/i18n/strings";
import type { Lang } from "../../../platform/i18n/langs";
import { plural } from "../../../platform/i18n/plural";
import { announce } from "../../../ui/controls/announce";

/** Tells a screen reader how many changes a rewrite proposed, and which one
 *  the review bar points at after ‹ / ›. Only the tab in front speaks. */
export function useRevisionAnnouncements({
  active,
  stops,
  streaming,
  position,
  t,
  lang,
}: {
  active: boolean;
  stops: number;
  streaming: boolean;
  position: number;
  t: Strings;
  lang: Lang;
}) {
  const last = useRef({ stops, streaming, position });
  useEffect(() => {
    const before = last.current;
    last.current = { stops, streaming, position };
    if (!active) return;
    // Counted once a rewrite is all in, or when changes arrive whole.
    if (!streaming && stops > 0 && (before.streaming || stops > before.stops))
      announce(plural(t.announceChangesProposed, stops, lang));
    if (position >= 0 && position !== before.position)
      announce(
        fill(t.announceChangePosition, {
          i: String(position + 1),
          n: String(stops),
        }),
      );
  }, [active, stops, streaming, position, t, lang]);
}
