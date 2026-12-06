import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { windowBarIpc } from "./ipc-app";

/** The window the app runs in. */
export function thisWindow(): Window {
  return getCurrentWindow();
}

/** The window's title, for the taskbar, Alt+Tab and window lists. */
export function setWindowTitle(title: string): Promise<void> {
  return windowBarIpc.setTitle(title);
}
