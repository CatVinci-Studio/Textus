import { ownerOf } from "../engine/scroll/scroll-owner";
import { quietZoom } from "../engine/zoom/tab-zoom";
import { pinchPicture } from "./pinch-picture";
import { zoomAnchor } from "./zoom-hold";

/**
 * A pinch over a rendered document: until it lands the page isn't laid
 * out again, only drawn - the column as it stands, scaled about the
 * fingers by how much its type grows at the fingers' zoom
 * (pinch-picture.ts). Where it lands, the zoom is set once, as a step
 * from the menu sets it: the page laid out by the stylesheets' rules
 * alone, the character under the fingers held by the page's scroll owner.
 *
 * So a pinch has no layout of its own to agree with the landing's: text
 * that keeps its lines lands as it was drawn; text as wide as its pane
 * wraps anew as it lands, at the size it was drawn. Whatever the page
 * holds (a table, a plugin's page, a note beside the text, writing
 * streamed in meanwhile) is in the picture as it is on the page, and a
 * frame costs the same on any length of document.
 */

export interface LivePinch {
  tab: HTMLElement;
  /** The zoom the fingers asked for last. */
  zoom: number;
  /** This frame drawn at `zoom`. */
  to(zoom: number): void;
  /** The pinch over: in the page's next frame (`now`: at once) the
   *  picture gone and `land` sets the zoom it lands at, the page held by
   *  the fingers' character in one write; `landed` once it is held. */
  end(land: () => void, now?: boolean, landed?: () => void): void;
}

/** Starts a pinch on `tab`'s rendered pane about viewport point (`x`,
 *  `y`), from zoom `base`; null where there is none (Source mode, split
 *  view: CodeMirror lays out only what shows, so each step is the zoom
 *  itself). */
export function startLivePinch(
  tab: HTMLElement,
  base: number,
  x: number,
  y: number,
): LivePinch | null {
  if (tab.querySelector(".source-view, .split-view")) return null;
  const scroller = tab.querySelector<HTMLElement>(".editor-scroll");
  const owner = ownerOf(scroller);
  const frame = scroller?.querySelector<HTMLElement>(".editor-content");
  const column = frame?.querySelector<HTMLElement>(".milkdown");
  const blocks = column?.querySelector<HTMLElement>(".ProseMirror");
  if (!scroller || !owner || !frame || !column || !blocks?.children.length)
    return null;
  const anchor = zoomAnchor(scroller, column, x, y);
  if (!anchor) return null;
  // Nothing is held or drawn anew by the scroll owner while the page is
  // drawn scaled: its boxes would read as moved.
  const endHold = owner.begin();
  const picture = pinchPicture(frame, y, scroller);
  const start = picture.at(base);
  frame.setAttribute("data-live-pinch", "");
  const pinch: LivePinch = {
    tab,
    zoom: base,
    to(zoom) {
      pinch.zoom = zoom;
      picture.draw(start, picture.at(zoom));
    },
    end(land, now = false, landed) {
      // The zoom's readers (the caret, a plugin's page, the session) hear
      // it once the page is held at it.
      const quiet = quietZoom();
      const mutate = () => {
        picture.remove();
        frame.removeAttribute("data-live-pinch");
        land();
        // After the change this runs in has put the page back.
        if (landed) queueMicrotask(landed);
      };
      // A hidden window draws no next frame: landed at once.
      if (now || document.hidden) {
        endHold();
        owner.change("zoom", mutate, anchor);
        quiet();
        return;
      }
      // Landed in the page's next frame, with what waits to be drawn: one
      // change, one write.
      endHold({
        anchor,
        mutate: () => {
          mutate();
          quiet();
        },
      });
    },
  };
  return pinch;
}
