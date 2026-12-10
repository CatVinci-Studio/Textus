import type * as Read from "../../../platform/bindings/plugins";
import type { Permission } from "./manifest";
import type { PluginCategory } from "./plugin-categories";

// A plugin's manifest as Rust reads and checks it
// (src-tauri/crates/plugins/src/manifest): the window takes what it is given and
// checks none of it again. These name the generated types for the window;
// only the permissions and the category are narrowed to the unions it
// matches on.

export type RequiredSetting = Read.RequiredSetting;
export type Requirement = Read.Requirement_Serialize;
export type MenuContribution = Read.MenuContribution_Serialize;
export type SnippetContribution = Read.SnippetContribution_Serialize;
export type FileIconThemeContribution = Read.FileIconThemeContribution;
export type SettingContribution = Read.SettingContribution_Serialize;
export type FloatingPlace = Read.FloatingPlace;
export type FloatingViewContribution = Read.FloatingViewContribution;
export type SuggestKind = Read.SuggestKind;
export type PageZoom = Read.PageZoom;
export type Contributes = Read.Contributes_Serialize;

export interface PluginManifest extends Omit<
  Read.PluginManifest_Serialize,
  "permissions" | "category"
> {
  permissions: Permission[];
  category?: PluginCategory;
}
