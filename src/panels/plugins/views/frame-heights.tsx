import type { CSSProperties } from "react";
import { BoundedCache } from "../../../platform/utils/bounded-cache";
// How tall each plugin block's page last said it was, by the block's widget
// key, and at which zoom of the document: the block made again (its tab
// reopened, scrolled back to) starts at that height instead of growing from
// nothing, then 120px, to it - at the zoom it is drawn at now.

/** A page's height in screen px with no limit on it, measured with the
 *  document at `zoom`. */
export interface FrameRoom {
  height: number;
  zoom: number;
}

const rooms = new BoundedCache<string, FrameRoom>({
  name: "plugin frames: heights",
  // Each small: the count bounds it first.
  maxEntries: 500,
  maxBytes: 64 * 1024,
  weigh: (key) => 80 + key.length * 2,
  release: "never",
});

export function rememberFrameRoom(key: string, room: FrameRoom): void {
  rooms.set(key, room);
}

/** The room `key`'s page last reported, if it has. */
export function frameRoom(key: string): FrameRoom | undefined {
  return rooms.get(key);
}

/** `room` as it is with the document at `zoom`: a frame made now is told
 *  that zoom, and is drawn out of the zoom its room names. */
export function roomAt(room: FrameRoom, zoom: number): FrameRoom {
  return { height: (room.height * zoom) / (room.zoom || 1), zoom };
}

/** The variables a block's frame, and its room while it has none, are
 *  sized by (plugin-code-blocks.css): its height grows with the document's
 *  zoom from the one it was measured at, in the same style pass as the
 *  text around it, until the page measures itself again. */
export function roomStyle(room: FrameRoom | undefined): Record<string, string> {
  return room
    ? { "--frame-h": `${room.height}px`, "--frame-zoom": String(room.zoom) }
    : {};
}

/** Sized as the frame it stands for (plugin-code-blocks.css). */
const FRAME_ROOM_CLASS = "plugin-frame-room";

/** The frame's room while it is made, before React draws the block. */
export function framePlaceholder(key: string): HTMLElement {
  const room = document.createElement("div");
  room.className = FRAME_ROOM_CLASS;
  for (const [name, value] of Object.entries(roomStyle(frameRoom(key))))
    room.style.setProperty(name, value);
  return room;
}

/** `framePlaceholder`, drawn by React (while the block's page is loaded). */
export function FramePlaceholder({ heightKey }: { heightKey: string }) {
  return (
    <div
      className={FRAME_ROOM_CLASS}
      style={roomStyle(frameRoom(heightKey)) as CSSProperties}
    />
  );
}
