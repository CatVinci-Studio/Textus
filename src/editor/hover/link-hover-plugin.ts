import { scopedView } from "../scoped-view";
import { openDocument } from "../../platform/utils/open-document";
import { Plugin } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { editorExtensions } from "../extension-points";
import {
  floatingCardKey,
  hideHoverCard,
  keepHoverCard,
  scheduleHide,
  showHoverCard,
} from "./hover-card";
import { hoverSpot } from "./hover-target";
import { onPinchBegins } from "../../ui/zoom/tab-zoom";

/** How long the pointer rests before a card is asked for. */
const REST_MS = 450;

/**
 * Quick looks at what a link, wikilink or citation points to: a resting
 * pointer asks the plugins' hover providers for a card. Nothing is asked
 * while no plugin provides one.
 */
export function createLinkHoverPlugin(docPath: () => string | null) {
  return $prose(() => {
    let waiting: { key: string; timer: ReturnType<typeof setTimeout> } | null =
      null;
    const stopWaiting = () => {
      if (waiting) clearTimeout(waiting.timer);
      waiting = null;
    };
    return new Plugin({
      props: {
        handleDOMEvents: {
          mousemove(view, event) {
            if (!editorExtensions().hasHoverProviders() || event.buttons !== 0)
              return false;
            const spot = hoverSpot(view, event, docPath());
            if (spot && spot.key === floatingCardKey()) {
              keepHoverCard();
              return false;
            }
            if (spot && spot.key === waiting?.key) return false;
            stopWaiting();
            if (floatingCardKey()) scheduleHide();
            if (!spot) return false;
            const key = spot.key;
            waiting = {
              key,
              timer: setTimeout(() => {
                void (async () => {
                  const target = await spot.resolve();
                  const card =
                    target && (await editorExtensions().provideHover(target));
                  if (waiting?.key !== key) return;
                  waiting = null;
                  if (!card) return;
                  // A document's card opens it, at the section linked to.
                  const open =
                    target.type === "document"
                      ? () =>
                          openDocument(target.path, {
                            anchor: target.heading ?? undefined,
                          })
                      : undefined;
                  showHoverCard(key, spot.rect, { ...card, open });
                })();
              }, REST_MS),
            };
            return false;
          },
          mouseleave() {
            stopWaiting();
            scheduleHide();
            return false;
          },
          mousedown() {
            stopWaiting();
            hideHoverCard(true);
            return false;
          },
          keydown(_view, event) {
            stopWaiting();
            if (event.key === "Escape" && floatingCardKey()) hideHoverCard();
            return false;
          },
        },
      },
      view: scopedView("link-hover", (_view, scope) => {
        // The card no longer sits by its link once the document scrolls.
        // Captured: scrolling doesn't bubble.
        scope.listen(
          window,
          "scroll",
          (event) => {
            // The card's own text scrolling keeps it.
            if ((event.target as Element | null)?.closest?.(".hover-card"))
              return;
            stopWaiting();
            hideHoverCard(true);
          },
          { capture: true },
        );
        const gone = () => {
          stopWaiting();
          hideHoverCard(true);
        };
        scope.add(onPinchBegins(gone));
        scope.add(gone);
      }),
    });
  });
}
