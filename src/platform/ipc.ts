/**
 * Typed wrappers around every Tauri command the frontend calls, grouped by
 * domain across the ipc-*.ts files and all re-exported from here.
 */
export { IpcError } from "./ipc-call";
export * from "./ipc-plugins";
export type { InstalledPlugin_Serialize as InstalledPlugin } from "./bindings/plugins";
export type { UpdateChannel } from "./update-channel";
export {
  fs,
  session,
  type HistoryKind,
  storage,
  drafts,
  ownNotes,
} from "./ipc-files";
export { type IndexedFile } from "./bindings/files";
export {
  windowIpc,
  menuIpc,
  clipboardIpc,
  systemIpc,
  links,
  webPages,
  webAssets,
  exportDoc,
  themes,
  themeGallery,
  cli,
  type BackgroundStatus,
  background,
  defaultEditor,
  distribution,
  updater,
  windowBarIpc,
} from "./ipc-app";
export {
  BACKGROUND_STATUS,
  type CliStatus,
  type DefaultEditorStatus,
} from "./bindings/app";
export { type CustomEndpointConfig, auth, imageHostAuth } from "./ipc-auth";
