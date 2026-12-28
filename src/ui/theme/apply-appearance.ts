import { paintsOnCpu } from "../../platform/cpu-paint";
import { columnContainerFor } from "./column-container";
import { nativeFiles } from "../../platform/native-files";
import { useEffect, useLayoutEffect } from "react";
import { useLatest } from "../../platform/utils/hooks/useLatest";
import { windowBarIpc } from "../../platform/ipc";
import {
  commitLookChangesWith,
  useSettings,
  type Settings,
  DOC_LINE_HEIGHTS,
  type DocLetterSpacing,
} from "../../platform/prefs/SettingsContext";
import { BUILTIN_CONTENT_THEMES } from "../../platform/prefs/builtin-themes";
import {
  UI_SIZE_NAMES,
  UI_TEXT_SCALES,
} from "../../platform/prefs/settings-values";
import { clearThemeChrome } from "../tokens/palette";
import { isMobileApp } from "../../platform/capabilities";
import { lazyModule } from "../../platform/lazy/lazy-module";
import { holdTransitionsOnThemeChange } from "./restyle-hold";
import { useSystemUiScale } from "./system-text-size";
import { tokenPx } from "../tokens/token-px";
import { writeThemeStyle } from "../tokens/appearance";
import { IN_DOCUMENT, zoomSheet } from "../zoom/zoom-lengths";
import { fadeLook, lookCanFade } from "../motion/look-fade";
import { flushSync } from "react-dom";
import {
  CUSTOM_CSS_STYLE_ID,
  USER_THEME_STYLE_ID as STYLE_ID,
} from "./style-ids";
import {
  applyImportedTheme,
  legacy,
  promoteCustomProperties,
  webFonts,
} from "./imported-theme";

const suppliedFont = lazyModule(
  "supplied-font",
  () => import("./supplied-font"),
);

/** The CSS letter-spacing for Word's character spacing; null keeps the
 *  theme's. */
export function letterSpacing(
  spacing: DocLetterSpacing,
  by: number,
): string | null {
  if (spacing === "auto") return null;
  if (spacing === "normal") return "normal";
  return `${spacing === "condensed" ? -by : by}pt`;
}

// Puts the appearance settings on the page: light or dark, the text width,
// the content theme and the user's Custom CSS, in that cascade order.

/** Custom CSS has had its web fonts asked for once (the start). */
let customFontsAsked = false;

/** Tells macOS the size's bar height, which its traffic lights centre on.
 *  The token is a calc(), so it is read resolved; nothing is sent before
 *  the page has laid it out. */
export function followWindowBar(): void {
  const height = tokenPx("--window-bar-height", { fresh: true });
  if (height > 0) void windowBarIpc.follow(height);
}

/** The window frame's look - layout, corners, glass, the sidebar's -
 *  set on <html>. */
function useFrameAttributes(settings: Settings): void {
  // The layout on <html> too: its lengths (layout-tokens.css) reach what
  // is drawn outside the window's shell - a lifted island, a menu. Before
  // the first paint: without it the frame's edges and gaps are unset.
  useLayoutEffect(() => {
    document.documentElement.dataset.layout = settings.layout;
  }, [settings.layout]);

  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      "data-plain-frame",
      settings.plainFrame,
    );
  }, [settings.plainFrame]);

  // The corners' step, for the shape tokens (ds-base.css); the boot
  // script sets the same before the first paint.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (settings.corners === "round") root.removeAttribute("data-corners");
    else root.setAttribute("data-corners", settings.corners);
  }, [settings.corners]);

  // The sidebar's panel name beside the rail (activity-rail.css); the boot
  // script sets the same before the first paint.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      "data-sidebar-title",
      settings.sidebarTitleShown,
    );
  }, [settings.sidebarTitleShown]);

  // Glass on what floats over the document (base.css); solid where the
  // window is painted through the CPU, which blurs slowly.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      "data-glass",
      settings.glass && !paintsOnCpu(),
    );
  }, [settings.glass]);

  // The sidebar's text at the interface's own size (ui-sizes.css); the
  // boot script sets the same before the first paint.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (settings.sidebarText === "smaller")
      root.removeAttribute("data-sidebar-text");
    else root.setAttribute("data-sidebar-text", settings.sidebarText);
  }, [settings.sidebarText]);
}

/** The page's width, picture alignment and the reader's type, set on
 *  <html>. */
function usePageAttributes(settings: Settings): void {
  useEffect(() => {
    const root = document.documentElement;
    if (settings.contentWidth === "auto")
      root.removeAttribute("data-content-width");
    else root.setAttribute("data-content-width", settings.contentWidth);
    root.toggleAttribute("data-first-line-indent", settings.firstLineIndent);
  }, [settings.contentWidth, settings.firstLineIndent]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.imageAlign === "center")
      root.removeAttribute("data-image-align");
    else root.setAttribute("data-image-align", settings.imageAlign);
  }, [settings.imageAlign]);

  // The reader's document size and spacing, over the theme's: set on the
  // root, the attributes let them win over an imported theme too.
  useEffect(() => {
    const root = document.documentElement;
    if (settings.docTextSize === "auto") {
      root.style.removeProperty("--doc-font-size");
      root.removeAttribute("data-doc-size");
    } else {
      root.style.setProperty("--doc-font-size", `${settings.docTextSize}px`);
      root.setAttribute("data-doc-size", "");
    }
    if (settings.docLineSpacing === "auto") {
      root.style.removeProperty("--doc-line-height");
      root.removeAttribute("data-doc-leading");
    } else {
      root.style.setProperty(
        "--doc-line-height",
        String(DOC_LINE_HEIGHTS[settings.docLineSpacing]),
      );
      root.setAttribute("data-doc-leading", "");
    }
    if (settings.docFont) {
      root.style.setProperty(
        "--doc-chosen-font",
        JSON.stringify(settings.docFont),
      );
      root.setAttribute("data-doc-font", "");
    } else {
      root.style.removeProperty("--doc-chosen-font");
      root.removeAttribute("data-doc-font");
    }
    const tracking = letterSpacing(
      settings.docLetterSpacing,
      settings.docLetterSpacingBy,
    );
    if (tracking === null) {
      root.style.removeProperty("--doc-letter-spacing");
      root.removeAttribute("data-doc-tracking");
    } else {
      root.style.setProperty("--doc-letter-spacing", tracking);
      root.setAttribute("data-doc-tracking", "");
    }
  }, [
    settings.docTextSize,
    settings.docLineSpacing,
    settings.docFont,
    settings.docLetterSpacing,
    settings.docLetterSpacingBy,
  ]);

  // The interface's font, before the system's (base.css).
  useEffect(() => {
    const root = document.documentElement;
    if (settings.uiFont)
      root.style.setProperty(
        "--ui-chosen-font",
        JSON.stringify(settings.uiFont),
      );
    else root.style.removeProperty("--ui-chosen-font");
  }, [settings.uiFont]);

  const { docFont, uiFont } = settings;
  useEffect(() => {
    if (docFont || uiFont || suppliedFont.peek())
      void suppliedFont.load().then((m) => m.supplyFonts([docFont, uiFont]));
  }, [docFont, uiFont]);
}

function useApplyAppearance(
  settings: Settings,
  setSettings: (patch: Partial<Settings>) => void,
): void {
  // Called from the theme effect only to fall back from a deleted theme;
  // a ref, so a new function each render doesn't re-run that effect.
  const setSettingsRef = useLatest(setSettings);
  // "system" removes the attribute, so the prefers-color-scheme rules answer
  // and an OS switch is followed live with no listener.
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", settings.theme);
    }
    // iOS's keyboard takes the window's dark or light; Android's bar icons
    // go light on a dark page (MainActivity).
    if (isMobileApp) nativeFiles.appearance(settings.theme);
  }, [settings.theme]);

  useFrameAttributes(settings);
  usePageAttributes(settings);

  // A factor on font sizes rather than CSS zoom on the panels: WebKit's zoom
  // leaves popovers and pointer coordinates in the unzoomed space.
  const system = useSystemUiScale();
  const uiScale =
    settings.uiSizeFollowsSystem && system ? system : settings.uiTextScale;
  useEffect(() => {
    const root = document.documentElement;
    const size = UI_SIZE_NAMES[UI_TEXT_SCALES.indexOf(uiScale)];
    if (!size || size === "medium") {
      root.style.removeProperty("--ui-text-scale");
      delete root.dataset.uiSize;
    } else {
      root.style.setProperty("--ui-text-scale", String(uiScale));
      root.dataset.uiSize = size;
    }
    if (root.dataset.windowChrome === "native") followWindowBar();
  }, [uiScale]);

  useEffect(() => {
    let styleEl = document.getElementById(
      CUSTOM_CSS_STYLE_ID,
    ) as HTMLStyleElement | null;
    columnContainerFor("custom", settings.customCss);
    if (!settings.customCss.trim()) {
      styleEl?.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = CUSTOM_CSS_STYLE_ID;
    }
    const style = styleEl;
    let current = true;
    const show = async (css: string) => {
      const { withCurrentVariables } = await legacy.load();
      if (!current) return;
      writeThemeStyle(style, zoomSheet(withCurrentVariables(css), IN_DOCUMENT));
      if (style.sheet) promoteCustomProperties(style.sheet.cssRules);
    };
    // In the document first: a <style> has a sheet to promote only there.
    document.head.appendChild(style);
    void show(settings.customCss);
    // Its web fonts come a moment later, fetched by Rust, once typing
    // pauses: not for every partial address. At start, at once.
    const delay = customFontsAsked ? 400 : 0;
    customFontsAsked = true;
    const fetchFonts = window.setTimeout(() => {
      void webFonts.load().then(async ({ withWebFonts }) => {
        const css = await withWebFonts(settings.customCss);
        if (current && css !== settings.customCss) void show(css);
      });
    }, delay);
    return () => {
      current = false;
      window.clearTimeout(fetchFonts);
    };
  }, [settings.customCss]);

  // Built-in themes are CSS-variable overlays set by attribute; imported
  // themes are arbitrary stylesheets injected as a <style>. Re-resolves on
  // theme/mode change and on OS switches in "system" mode.
  useEffect(() => {
    const root = document.documentElement;

    function clearInjectedStyle() {
      document.getElementById(STYLE_ID)?.remove();
      root.removeAttribute("data-user-theme");
      root.removeAttribute("data-light-page");
      columnContainerFor("theme", null);
      clearThemeChrome();
    }

    // The boot script's first-paint colour would outlast a theme change.
    root.style.removeProperty("--boot-bg");
    // Which theme, for plugins that keep colours per theme.
    root.dataset.themeId = settings.themeId;
    const builtin = BUILTIN_CONTENT_THEMES.find(
      (t) => t.id === settings.themeId,
    );
    if (builtin) {
      if (builtin.id === "default") root.removeAttribute("data-content-theme");
      else root.setAttribute("data-content-theme", builtin.id);
      clearInjectedStyle();
      return;
    }

    const userTheme = settings.userThemes.find(
      (t) => t.id === settings.themeId,
    );
    if (!userTheme) {
      // Unknown or deleted theme (e.g. loaded from a stale settings blob) -
      // fall back to default rather than silently doing nothing.
      root.removeAttribute("data-content-theme");
      clearInjectedStyle();
      if (settings.themeId !== "default")
        setSettingsRef.current({ themeId: "default" });
      return;
    }

    return applyImportedTheme(userTheme, settings.theme, settings.userThemes);
  }, [settings.themeId, settings.theme, settings.userThemes, setSettingsRef]);
}

/** A new theme, or light or dark, committed inside the window's cross-fade
 *  (look-fade.ts) and at once there - effects and all - so the page is
 *  already the new look when the browser pictures it. */
function commitInFade(change: () => void): void {
  if (lookCanFade()) fadeLook(() => flushSync(change));
  else change();
}

/** Applies the settings' look to the window: rendered once, inside the
 *  settings provider. */
export function AppearanceSync(): null {
  const { settings, setSettings } = useSettings();
  useApplyAppearance(settings, setSettings);
  useEffect(() => holdTransitionsOnThemeChange(), []);
  useEffect(() => commitLookChangesWith(commitInFade), []);
  return null;
}
