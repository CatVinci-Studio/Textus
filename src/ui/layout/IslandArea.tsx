import {
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  panesOf,
  type LayoutNode,
  type Pane,
  type SplitDirection,
} from "./tree";
import { isSplit, type SplitLayout } from "./ops";
import { islandKeys } from "./island-keys";
import { IslandNumbers } from "./IslandNumbers";
import { FrameSnapshot } from "../frame/FrameSnapshot";
import { SplitDivider } from "./SplitDivider";
import type { Strings } from "../../platform/i18n/strings";
import { rectStyle, type Rect } from "../frame/rect";
import {
  leastHeight,
  leastWidth,
  solveIslands,
  type IslandsLayout,
} from "../frame/solve";
import { barEndRoom, useBarObstacles } from "./row-insets";
import { dividerKey, type PlacedIsland } from "../frame/island-parts";
import { useIslandRoom, type IslandRoom } from "../frame/useIslandRoom";
import { usePanelWidth } from "../frame/panel-width";
import { islandRule } from "../frame/island-rules";
import {
  contentMinOf,
  contentMinVersion,
  onContentMin,
} from "../frame/content-min";
import { inViewport, useIslandFrame } from "../frame/useIslandFrame";
import type { RoomCheck } from "../frame/frame-store";
import { foldPanels } from "./fold";
import { useKeyed } from "../../platform/utils/hooks/useKeyed";
import { useHeldShare, withHeld } from "./held-share";
import "./split-panes.css";

/** Where one island goes in the area, in pixels. */
interface IslandPlace {
  paneId: string;
  /** Its row of tabs, and its sheet under it. */
  row?: CSSProperties;
  sheet?: CSSProperties;
  /** Its row and its sheet together: the sheet of an island that shows no
   *  row reaches up into it. */
  whole?: CSSProperties;
  /** Its row is under another island's, not in the window bar's. */
  inner: boolean;
  /** No floating sheets: a clean sheet's, Zen's (Island's plain). */
  plain: boolean;
  /** Its key in the window's frame: its parts' data-frame. */
  frame: string;
  /** Its sheet runs to the window's far side, or to its foot: those
   *  corners go square against the window's edge (island.css). */
  atEnd: boolean;
  atFoot: boolean;
}

/** The islands' content: given where each goes and the key each is drawn
 *  under, draws them all. */
export type IslandContent = (
  places: { pane: Pane; place: IslandPlace; key: string }[],
) => ReactNode;

/**
 * The islands' area (design-language.md 5.7): the layout solved in pixels
 * (frame/solve.ts), each island placed there and moved by the window's one
 * clock (useIslandFrame), the dividers in the gaps between them. It knows
 * no tab's content: `content` draws it at the places it is given.
 */
export function IslandArea({
  layout: model,
  rows,
  plain,
  isPanel,
  content,
  t,
}: {
  /** The window's islands, one when unsplit. */
  layout: SplitLayout;
  /** The islands show rows of tabs. */
  rows: boolean;
  plain: boolean;
  /** A panel's island (the AI, Settings): it keeps its width. */
  isPanel: (pane: Pane) => boolean;
  content: IslandContent;
  t: Strings;
}) {
  const ref = useRef<HTMLElement>(null);
  // As drawn: a divider held moves the islands before the model hears.
  const layout = withHeld(model, useHeldShare());
  const keyed = useRef(new Map<string, string>());
  const panel = usePanelWidth();
  useSolveAgain();
  const split = isSplit(layout);
  const room = useIslandRoom(ref, `${split} ${rows} ${plain}`);
  const all = panesOf(layout.root);
  const { keys, byTab } = islandKeys(all, keyed.current);
  keyed.current = byTab;
  const area = room && boxOf(room, rows);
  const solved =
    room && area && solve(room, area, layout.root, rows, panel, isPanel);
  const places = all.map((pane, i) => {
    const rects = solved?.islands.get(pane.id);
    return {
      pane,
      key: keys[i],
      place: {
        paneId: pane.id,
        row: rects?.row ? rectStyle(rects.row) : undefined,
        sheet: rects && rectStyle(rects.sheet),
        whole: rects && rectStyle(rects.whole),
        inner: rects?.inner ?? false,
        plain,
        frame: keys[i],
        ...edgesOf(rects?.sheet, area, room),
      },
    };
  });
  const placed: PlacedIsland[] = places.flatMap(({ pane, key }) => {
    const rects = solved?.islands.get(pane.id);
    return rects
      ? [{ key, paneId: pane.id, rects, tabs: pane.tabs, front: pane.front }]
      : [];
  });
  // Drawn again when an island comes, goes or changes its tabs - not as
  // they only move or resize: the window's clock places them (useIslandFrame).
  const shape = places
    .map(
      ({ pane, key, place }) =>
        `${key}:${pane.id}:${pane.front ?? ""}:${pane.tabs.join(",")}:${place.inner}:${place.plain}:${!!place.sheet}:${place.atEnd}:${place.atFoot}`,
    )
    .join(" ");
  const drawn = useDrawnByShape(content, places, shape);
  // What the docks beside the area leave room for (useNarrowSidebar).
  const need =
    room &&
    leastWidth({
      root: layout.root,
      gap: room.gap,
      rowHeight: 0,
      endRoom: rows ? barEndRoom() : 0,
      rule: ruleFor(panel, isPanel),
    }) +
      room.inset +
      room.end;
  // What a layout lacks with its islands at their least, and what its
  // panels' islands would give folding (frame-store's RoomCheck).
  const fits = (root: LayoutNode, keep: ReadonlySet<string>): RoomCheck => {
    if (!room || !area) return { short: 0, panels: 0 };
    const least = (node: LayoutNode) => {
      const input = {
        root: node,
        gap: room.gap,
        rowHeight: 0,
        endRoom: rows ? barEndRoom() : 0,
        rule: ruleFor(panel, isPanel),
      };
      return {
        w: leastWidth(input),
        h: leastHeight(input) + (rows ? room.bar : 0),
      };
    };
    const now = least(root);
    // Too low is no room either: nothing gives height.
    if (now.h > area.h + 0.5) return { short: Infinity, panels: 0, low: true };
    const folded =
      root.kind === "pane"
        ? now
        : least(foldPanels({ ...layout, root }, isPanel, keep).root);
    return { short: now.w - area.w, panels: now.w - folded.w };
  };
  // Where another layout's islands would stand in the area as it is now:
  // a drag tests against the layout it began over, not its preview.
  const place = (root: LayoutNode) => {
    if (!room || !area) return null;
    const { islands } = solve(room, area, root, rows, panel, isPanel);
    return inViewport(
      room,
      panesOf(root).flatMap((pane) => {
        const rects = islands.get(pane.id);
        return rects ? [{ key: pane.id, paneId: pane.id, rects }] : [];
      }),
    );
  };
  useIslandFrame(ref, room, area, solved, placed, need || 0, fits, place);
  return (
    <main
      ref={ref}
      className={split ? "main-pane main-pane-split" : "main-pane"}
      data-split={split ? layout.root.direction : undefined}
    >
      <FrameSnapshot />
      {drawn}
      <IslandNumbers />
      {solved?.dividers.map(({ line, rect, before, after, fixed }) => (
        <SplitDivider
          key={dividerKey(line.path, line.index)}
          frame={dividerKey(line.path, line.index)}
          layout={layout}
          line={line}
          style={rectStyle(rect)}
          // Up through the window bar's row only from the islands' top:
          // one lower down stops at the island above.
          reach={!!area && rect.y <= area.y + 0.5}
          sides={{ before, after }}
          fixed={fixed}
          t={t}
        />
      ))}
    </main>
  );
}

/** Whether `sheet` reaches the window's far side and foot: the area's
 *  edges, with no inset left there. */
function edgesOf(
  sheet: Rect | undefined,
  area: Rect | null | undefined,
  room: IslandRoom | null,
): { atEnd: boolean; atFoot: boolean } {
  if (!sheet || !area || !room) return { atEnd: false, atFoot: false };
  return {
    atEnd: room.end === 0 && sheet.x + sheet.w >= area.x + area.w - 0.5,
    atFoot: room.foot === 0 && sheet.y + sheet.h >= area.y + area.h - 0.5,
  };
}

/** The islands' box in the area: inset from its start, far side and foot; without
 *  rows, under the window bar. */
function boxOf(room: IslandRoom, rows: boolean): Rect {
  // With no row of tabs the sheet clears what of the window bar lies over
  // the area: all of it, or, the bar a row of its own, half an inset under
  // it, close to the title it goes by.
  const top = rows ? 0 : Math.max(room.inset / 2, room.bar - room.origin.y);
  return {
    x: room.inset,
    y: top,
    w: Math.max(0, room.w - room.inset - room.end),
    h: Math.max(0, room.h - top - room.foot),
  };
}

/** The islands drawn again when one comes, goes or changes its tabs - not
 *  as they only move or resize: the window's clock places them. */
function useDrawnByShape(
  content: IslandContent,
  places: Parameters<IslandContent>[0],
  shape: string,
): ReactNode {
  const shaped = useKeyed(places, shape);
  return useMemo(() => content(shaped), [content, shaped]);
}

/** Solved again as an island's content measures a new least width, and
 *  as the window bar's buttons change what the top-right island keeps. */
function useSolveAgain() {
  useSyncExternalStore(onContentMin, contentMinVersion);
  useBarObstacles();
}

function solve(
  room: IslandRoom,
  box: Rect,
  root: LayoutNode,
  rows: boolean,
  panel: number,
  isPanel: (pane: Pane) => boolean,
): IslandsLayout {
  return solveIslands({
    root,
    box,
    gap: room.gap,
    rowHeight: rows ? room.bar : 0,
    innerRowHeight: rows ? room.row : 0,
    endRoom: barEndRoom(),
    rule: ruleFor(panel, isPanel),
  });
}

/** Each island's rule: a panel's or a document's, raised to its front
 *  tab's measured least. */
function ruleFor(panel: number, isPanel: (pane: Pane) => boolean) {
  return (pane: Pane, direction: SplitDirection) =>
    islandRule(isPanel(pane), direction, panel, contentMinOf(pane.front));
}
