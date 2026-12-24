import type { Strings, TextKey } from "../i18n/strings";

/// Built-in content themes override `--doc-*` variables (the frame themes
/// also paint the frame: theme/frame-themes.css); "default"
/// means none are active. A setting naming a withdrawn one (Parchment)
/// falls back to the default.
type BuiltinContentThemeId = "default" | "paper" | "slate" | "forest" | "prism";

/// `nameKey` gives the picker label in the app language; `name` is the
/// English fallback. Each defines a light and a dark palette, so switching
/// appearance never half-applies.
export const BUILTIN_CONTENT_THEMES: {
  id: BuiltinContentThemeId;
  name: string;
  nameKey: TextKey;
}[] = [
  { id: "default", name: "Default", nameKey: "themeNameDefault" },
  { id: "paper", name: "Paper", nameKey: "themeNamePaper" },
  { id: "slate", name: "Slate", nameKey: "themeNameSlate" },
  { id: "forest", name: "Forest", nameKey: "themeNameForest" },
  // A gradient across the frame (theme/frame-themes.css).
  { id: "prism", name: "Prism", nameKey: "themeNamePrism" },
];

/** Every theme there is to choose, built in then installed, by its name in
 *  the app's language: what each menu of themes lists. */
export function themeChoices(
  t: Strings,
  installed: readonly { id: string; name: string }[],
): { id: string; name: string }[] {
  return [
    ...BUILTIN_CONTENT_THEMES.map(({ id, nameKey }) => ({
      id,
      name: t[nameKey],
    })),
    ...installed.map(({ id, name }) => ({ id, name })),
  ];
}
