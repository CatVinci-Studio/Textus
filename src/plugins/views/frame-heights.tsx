import { BoundedCache } from "../../utils/bounded-cache";
// How tall each plugin block's page last said it was, by the block's widget
// key: the block made again (its tab reopened, scrolled back to) starts at
// that height instead of growing from nothing, then 120px, to it.

/** Each block's height: its key and a number. */
const heights = new BoundedCache<string, number>({
  name: "plugin frames: heights",
  // Each small: the count bounds it first.
  maxEntries: 500,
  maxBytes: 64 * 1024,
  weigh: (key) => 64 + key.length * 2,
  release: "never",
});

export function rememberFrameHeight(key: string, height: number): void {
  heights.set(key, height);
}

/** The height `key`'s page last reported, if it has. */
export function frameHeight(key: string): number | undefined {
  return heights.get(key);
}

/** Sized as the frame it stands for (plugin-code-blocks.css). */
const FRAME_ROOM_CLASS = "plugin-frame-room";

/** The frame's room while it is made: what its page last reported, else
 *  the stylesheet's first height. */
export function framePlaceholder(key: string): HTMLElement {
  const room = document.createElement("div");
  room.className = FRAME_ROOM_CLASS;
  const height = frameHeight(key);
  if (height !== undefined) room.style.height = `${height}px`;
  return room;
}

/** `framePlaceholder`, drawn by React (while the block's page is loaded). */
export function FramePlaceholder({ heightKey }: { heightKey: string }) {
  const height = frameHeight(heightKey);
  return (
    <div
      className={FRAME_ROOM_CLASS}
      style={height === undefined ? undefined : { height }}
    />
  );
}
