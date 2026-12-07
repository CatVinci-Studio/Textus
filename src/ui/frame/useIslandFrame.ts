import {
  setFrameLayout,
  setLayoutFits,
  setLayoutPlacer,
  type FrameIsland,
  type RoomCheck,
} from "./frame-store";
import type { LayoutNode } from "../layout/tree";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { gripHeld } from "./grip";
import { frameClock } from "./clock";
import { islandParts, type PlacedIsland } from "./island-parts";
import type { IslandsLayout } from "./solve";
import type { IslandRoom } from "./useIslandRoom";
import type { Rect } from "./rect";

/** The room left of the islands' area (the rail, the sidebar's column),
 *  moving with them: what the sidebar is revealed by, on their frames. */
export const BEFORE_ISLANDS = "before-islands";

/**
 * Hands the islands' parts to the window's clock after each commit, before
 * the frame is drawn: they move from where they are to where the solver
 * put them. Placed at once the first time, when the window itself was
 * resized, and while a divider or the sidebar's edge is held.
 */
export function useIslandFrame(
  area: RefObject<HTMLElement | null>,
  room: IslandRoom | null,
  box: Rect | null,
  solved: IslandsLayout | null,
  islands: readonly PlacedIsland[],
  /** The width they need at the least (frame-store's need). */
  need: number,
  /** How another layout would fit this area (frame-store). */
  fits: (root: LayoutNode, keep: ReadonlySet<string>) => RoomCheck,
  /** How another layout would be placed in it (frame-store). */
  place: (root: LayoutNode) => readonly FrameIsland[] | null,
): void {
  const last = useRef<{
    shell: IslandRoom["shell"];
    sign: string;
    held: string;
  } | null>(null);
  const attached = useRef(new Set<string>());
  useLayoutEffect(() => {
    setLayoutFits(fits);
    setLayoutPlacer(place);
    const main = area.current;
    if (!main || !room || !box || !solved) return;
    const parts = islandParts(
      islands,
      solved.dividers.map((d) => ({
        path: d.line.path,
        index: d.line.index,
        rect: d.rect,
      })),
      box,
      room.origin,
    );
    parts.set(BEFORE_ISLANDS, {
      rect: { x: 0, y: 0, w: room.origin.x, h: room.shell.h },
    });
    const sign = [...parts]
      .map(([k, p]) => `${k}:${p.rect.x},${p.rect.y},${p.rect.w},${p.rect.h}`)
      .join(" ");
    // What the islands hold, which the published layout carries too.
    const held = `${need} ${room.origin.x},${room.origin.y},${room.shellAt.x},${room.shellAt.y} ${islands
      .map((i) => `${i.key}:${i.paneId}:${i.front}:${i.tabs.join(",")}`)
      .join(" ")}`;
    const was = last.current;
    // A render that moved and changed nothing (a keystroke): nothing to
    // find, publish or place.
    if (was?.sign === sign && was.held === held) return;
    // Its parts' elements, found by their keys: React draws them, the
    // clock places them.
    const found = new Set<string>();
    for (const el of main.querySelectorAll<HTMLElement>("[data-frame]")) {
      frameClock.attach(el.dataset.frame!, el);
      found.add(el.dataset.frame!);
    }
    for (const key of attached.current)
      if (!found.has(key)) frameClock.attach(key, null);
    attached.current = found;
    publish(room, islands, need);
    const resized =
      was && (was.shell.w !== room.shell.w || was.shell.h !== room.shell.h);
    const animate = !!was && !resized && !gripHeld();
    last.current = { shell: room.shell, sign, held };
    frameClock.set("islands", parts, room.origin, animate);
  });
  // Gone with its area: its parts let go.
  useLayoutEffect(
    () => () => {
      for (const key of attached.current) frameClock.attach(key, null);
      frameClock.drop("islands");
    },
    [],
  );
}

/** The solve, in the viewport's pixels, for what reads the islands' places. */
function publish(
  room: IslandRoom,
  islands: readonly PlacedIsland[],
  need: number,
) {
  setFrameLayout({
    islands: inViewport(room, islands),
    origin: viewportOrigin(room),
    need: Math.round(need),
  });
}

const viewportOrigin = (room: IslandRoom) => ({
  x: room.origin.x + room.shellAt.x,
  y: room.origin.y + room.shellAt.y,
});

/** Islands as solved in the area, in the viewport's pixels. */
export function inViewport(
  room: IslandRoom,
  islands: readonly Pick<PlacedIsland, "key" | "paneId" | "rects">[],
): FrameIsland[] {
  const { x: dx, y: dy } = viewportOrigin(room);
  const at = (r: Rect): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });
  return islands.map(({ key, paneId, rects }) => ({
    key,
    paneId,
    row: rects.row && at(rects.row),
    sheet: at(rects.sheet),
    whole: at(rects.whole),
  }));
}
