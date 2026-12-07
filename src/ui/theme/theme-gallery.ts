import { themeGallery } from "../../platform/ipc";
import type { GalleryTheme_Serialize as GalleryThemeAnswer } from "../../platform/bindings/settings";
import type { UserThemeMeta } from "../../platform/prefs/SettingsContext";
import { saveUserTheme } from "./theme-import";

/// The public theme gallery: what Settings lists, and installing a theme as a
/// user theme that remembers its source, so a newer version shows as an update.

/** One theme of the gallery's catalog. */
export type GalleryTheme = GalleryThemeAnswer;

type GalleryStatus = "install" | "installed" | "update";

/** A theme as the UI's language shows it: the catalog's words for that
 *  language, or its base's, over the English. Traditional Chinese reads the
 *  English, as the gallery has no words of its own for it. */
export function localizedTheme(theme: GalleryTheme, lang: string) {
  const base = lang.split("-")[0];
  const words =
    theme.l10n?.[lang] ?? (lang === "zh-Hant" ? undefined : theme.l10n?.[base]);
  return {
    ...theme,
    name: words?.name || theme.name,
    description: words?.description || theme.description,
  };
}

export function installedCopy(
  theme: GalleryTheme,
  userThemes: UserThemeMeta[],
): UserThemeMeta | undefined {
  return userThemes.find((th) => th.gallery?.id === theme.id);
}

/** Whether the catalog's `updated` is later than the installed copy's.
 *  Both are ISO timestamps; one that doesn't parse counts as newer when it
 *  differs, so a changed theme is never stuck without an update. */
export function isNewer(catalog: string, installed: string): boolean {
  const a = Date.parse(catalog);
  const b = Date.parse(installed);
  if (Number.isNaN(a) || Number.isNaN(b)) return catalog !== installed;
  return a > b;
}

export function galleryStatus(
  theme: GalleryTheme,
  installed: UserThemeMeta | undefined,
): GalleryStatus {
  if (!installed?.gallery) return "install";
  return isNewer(theme.updated, installed.gallery.updated)
    ? "update"
    : "installed";
}

/** Downloads a gallery theme and saves it as a user theme - over
 *  `installed` when it is an update, so its id (and selection) stays. */
export async function installGalleryTheme(
  theme: GalleryTheme,
  installed?: UserThemeMeta,
): Promise<UserThemeMeta> {
  const [css, darkCss] = await Promise.all([
    themeGallery.css(theme.css, {
      version: theme.updated,
      update: !!installed,
    }),
    theme.darkCss ? themeGallery.css(theme.darkCss) : undefined,
  ]);
  return saveUserTheme(
    css,
    {
      name: theme.name,
      gallery: { id: theme.id, updated: theme.updated, source: theme.source },
    },
    installed?.id,
    darkCss,
  );
}
