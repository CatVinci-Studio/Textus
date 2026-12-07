import { getVersion } from "@tauri-apps/api/app";

export type { Update } from "@tauri-apps/plugin-updater";

/** The app's version. */
export function appVersion(): Promise<string> {
  return getVersion();
}
