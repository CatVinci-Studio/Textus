/**
 * Installed fonts, and the chosen text fonts served from their files
 * wherever Rust gives files (the Mac): WKWebView was seen not to find the
 * fonts in ~/Library/Fonts by name, though fontdb lists them. Served
 * always, so what draws never depends on what the web view finds.
 */

import type { FontFamily } from "../../platform/bindings/settings";
import { systemIpc } from "../../platform/ipc";
import { fileSrc } from "../../platform/file-src";

export const SUPPLIED_FONT_STYLE_ID = "textus-supplied-font";

let families: Promise<FontFamily[]> | null = null;
/** Read once per session: the list is a few hundred names and rarely
 *  changes while Textus runs. Shape from Rust's commands/fonts.rs. */
export function fontFamilies(): Promise<FontFamily[]> {
  // Without the native side (the browser build) there is no list.
  families ??= systemIpc
    .fontFamilies()
    .then((list) => (Array.isArray(list) ? list : []))
    .catch(() => []);
  return families;
}

/** One `@font-face` per file of `family`, under the name it is set by. */
export function fontFaceCss(name: string, family: FontFamily): string {
  return family.files
    .map(
      (file) =>
        `@font-face { font-family: ${JSON.stringify(name)}; ` +
        `src: url(${JSON.stringify(fileSrc(file.path))}); ` +
        `font-weight: ${file.weight}; ` +
        `font-style: ${file.italic ? "italic" : "normal"}; }`,
    )
    .join("\n");
}

const findFamily = (list: readonly FontFamily[], name: string) =>
  list.find((f) => f.name === name || f.local.some((l) => l.name === name));

/** The `@font-face` rules for `names`: a theme carries them, so it shows
 *  its fonts wherever it goes. */
export async function themeFontFaces(
  names: readonly string[],
): Promise<string> {
  const wanted = [...new Set(names)].filter(Boolean);
  if (!wanted.length) return "";
  const list = await fontFamilies();
  return wanted
    .map((name) => {
      const family = findFamily(list, name);
      return family ? fontFaceCss(name, family) : "";
    })
    .filter(Boolean)
    .join("\n");
}

let latest = "";
/** Serves the fonts chosen from their files ("" for none); removes what an
 *  earlier choice served. */
export async function supplyFonts(names: readonly string[]): Promise<void> {
  const asked = names.join("\n");
  latest = asked;
  const css = await themeFontFaces(names);
  if (latest !== asked) return;
  let style = document.getElementById(SUPPLIED_FONT_STYLE_ID);
  if (!css) return style?.remove();
  if (!style) {
    style = document.createElement("style");
    style.id = SUPPLIED_FONT_STYLE_ID;
    document.head.appendChild(style);
  }
  if (style.textContent !== css) style.textContent = css;
}
