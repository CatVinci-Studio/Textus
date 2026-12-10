import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import type { Settings } from "../platform/prefs/SettingsContext";
import { createBlockHandlesPlugin } from "./blocks/block-handles-plugin";
import { dragAutoscrollPlugin } from "./keys/drag-autoscroll-plugin";
import { marginClickPlugin } from "./keys/margin-click-plugin";
import { pointerHoldPlugin, untouchedPlugin } from "./pointer-hold";
import { createDrawnCaretPlugin } from "./drawn-caret-plugin";
import { textDragPlugin } from "./text-drag-plugin";

/** What the mouse and finger do in a document being written, in order. */
export function pointerPlugins(settings: {
  readonly current: Settings;
}): MilkdownPlugin[] {
  return [
    // Before the margin's clicks: held before they move the selection.
    pointerHoldPlugin,
    untouchedPlugin,
    dragAutoscrollPlugin,
    textDragPlugin,
    marginClickPlugin,
    createBlockHandlesPlugin(),
    // On every device: WKWebView paints its own caret after ghost text,
    // and late after revealed source moves the line, on a phone too. A
    // touch selection's handles and loupe follow the selection, not it.
    createDrawnCaretPlugin({ glide: () => settings.current.smoothCaret }),
  ].flat();
}
