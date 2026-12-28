/* global window, document, navigator, MutationObserver */
// Runs in every app webview before the page's own scripts (settings.rs's
// boot_script appends the call with the snapshot). Two jobs:
//
// 1. Publish the snapshot as `window.__BOOT__`, which the frontend reads
//    synchronously (src/platform/storage/boot.ts) instead of localStorage.
// 2. Put the appearance settings on the document NOW, so the first frame is
//    already in the right theme. React applies the same things again once
//    it mounts (src/ui/theme/apply-appearance.ts) - the element ids and attributes here
//    must stay the ones it uses, so it takes these over instead of adding
//    second copies.
//
// Plain JavaScript with no imports: it is injected as a string.
window.__textusBoot = function (boot, themeCss) {
  delete window.__textusBoot;
  // Only the app's own pages get the settings: the script runs on every
  // page load in the window, wherever it has been sent.
  var at = window.location;
  var own =
    at.protocol === "tauri:" ||
    at.hostname === "tauri.localhost" ||
    at.hostname === "localhost" ||
    at.hostname === "127.0.0.1";
  if (!own) return;
  window.__BOOT__ = boot;
  var settings = boot.settings || {};
  // The settings' values as the frontend has them (prefs/appearance-tables.json).
  var tables = boot.tables || {};

  // The system's text size, as a factor, and the bounds of its steps; null
  // on a desktop. The iOS and Android apps set it before this script
  // (src/platform/native-viewport.ts).
  function systemSize() {
    var sizes = tables.uiSystemSizes || {};
    var told = window.__textusNative;
    if (!told || !told.fontScale) return null;
    var android = /android/i.test(navigator.userAgent);
    var bounds = android ? sizes.android : sizes.ios;
    return bounds ? { size: told.fontScale, bounds: bounds } : null;
  }

  function apply(root) {
    // As localeOf() in src/platform/i18n/langs.ts: a UI language, with Chinese given
    // the region that picks its glyphs.
    var langs = tables.langs || [];
    if (langs.indexOf(settings.language) >= 0)
      root.setAttribute(
        "lang",
        (tables.locales || {})[settings.language] || settings.language,
      );
    if (settings.theme === "light" || settings.theme === "dark")
      root.setAttribute("data-theme", settings.theme);
    // The theme's page colour for index.html's first paint; the app's own
    // stylesheets take over (apply-appearance.ts removes it).
    if (typeof boot.background === "string")
      root.style.setProperty("--boot-bg", boot.background);
    // The frame's edges and gaps hang on it (layout-tokens.css); the first
    // of the table is the default.
    var layouts = tables.layouts || [];
    if (layouts.length)
      root.setAttribute(
        "data-layout",
        layouts.indexOf(settings.layout) >= 0 ? settings.layout : layouts[0],
      );
    // The frame in the page's own colour (base.css), from the first frame.
    if (settings.plainFrame === true) root.setAttribute("data-plain-frame", "");
    if (settings.corners === "small" || settings.corners === "square")
      root.setAttribute("data-corners", settings.corners);
    if (settings.sidebarTitleShown === true)
      root.setAttribute("data-sidebar-title", "");
    if (settings.glass !== false && !boot.cpuPaint)
      root.setAttribute("data-glass", "");
    if ((tables.contentWidths || []).indexOf(settings.contentWidth) >= 0)
      root.setAttribute("data-content-width", settings.contentWidth);
    // But 1, the stylesheet's own default, and its preset (ui-sizes.css);
    // theme/apply-appearance.ts sets the same.
    var scale =
      (tables.uiTextScalesBefore || {})[String(settings.uiTextScale)] ||
      settings.uiTextScale;
    // Or the system's text size's step on a phone or tablet
    // (theme/system-text-size.ts; the default, settings-normalise.ts).
    var follows =
      settings.uiSizeFollowsSystem === true ||
      (settings.uiSizeFollowsSystem === undefined &&
        (settings.uiTextScale === undefined || settings.uiTextScale === 1));
    var system = follows ? systemSize() : null;
    if (system !== null) {
      var bounds = system.bounds;
      var at = 0;
      while (at < bounds.length && system.size > bounds[at]) at++;
      scale = (tables.uiTextScales || [])[at];
    }
    var step = (tables.uiTextScales || []).indexOf(scale);
    if (scale !== 1 && step >= 0) {
      root.style.setProperty("--ui-text-scale", String(scale));
      root.setAttribute("data-ui-size", tables.uiSizeNames[step]);
    }
    // The sidebar's text at the interface's size (ui-sizes.css;
    // apply-appearance.ts sets the same).
    if (settings.sidebarText === "same")
      root.setAttribute("data-sidebar-text", "same");
    // The interface's font (apply-appearance.ts sets the same).
    if (settings.uiFont && typeof settings.uiFont === "string")
      root.style.setProperty(
        "--ui-chosen-font",
        JSON.stringify(settings.uiFont.trim()),
      );
    // The reader's document size and spacing (DOC_TEXT_SIZES and
    // DOC_LINE_HEIGHTS in prefs/settings-types.ts; apply-appearance.ts).
    if (typeof settings.docTextSize === "number") {
      root.style.setProperty("--doc-font-size", settings.docTextSize + "px");
      root.setAttribute("data-doc-size", "");
    }
    var leading = (tables.docLineHeights || {})[settings.docLineSpacing];
    if (leading) {
      root.style.setProperty("--doc-line-height", String(leading));
      root.setAttribute("data-doc-leading", "");
    }
    // The built-in themes but "default" (the absence of the attribute).
    var builtin = tables.contentThemes || [];
    if (builtin.indexOf(settings.themeId) >= 0)
      root.setAttribute("data-content-theme", settings.themeId);
    else if (themeCss) root.setAttribute("data-user-theme", "");
  }

  function promote(rules) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      var style = rule.style;
      if (style)
        for (var j = 0; j < style.length; j++) {
          var name = style[j];
          if (name.indexOf("--") === 0 && !style.getPropertyPriority(name))
            style.setProperty(name, style.getPropertyValue(name), "important");
        }
      if (rule.cssRules) promote(rule.cssRules);
    }
  }

  function addStyle(id, css) {
    var style = document.createElement("style");
    style.id = id;
    style.textContent = css;
    document.head.appendChild(style);
  }

  // isEffectiveDark() in src/ui/theme/imported-theme.ts.
  function effectiveDark() {
    return (
      settings.theme === "dark" ||
      (settings.theme !== "light" &&
        !!window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches)
    );
  }

  // Stylesheets go at the END of <head>, after the app's own CSS, where
  // React keeps them too: custom CSS has to win ties with the theme, and
  // both with App.css. So they wait for <body> to start, which means <head>
  // (and its stylesheet links) has been parsed - and nothing is painted
  // before there's a body to paint.
  function addStyles() {
    if (themeCss) {
      var dark = effectiveDark();
      var source = dark && themeCss.dark ? themeCss.dark : themeCss.light;
      // A one-design theme keeps its light page in the dark appearance
      // (applyImportedTheme() in src/ui/theme/imported-theme.ts).
      if (dark && !themeCss.dark)
        document.documentElement.setAttribute("data-light-page", "");
      // adaptTyporaCss() in src/ui/theme/typora-compat.ts.
      var css = source.replace(
        /\bthead\b(?:\s*>?\s*tr\b)?/g,
        "tr[data-is-header]",
      );
      // namedSystemFonts() in src/ui/theme/typora-compat.ts, on iOS.
      var ios =
        /^(iPhone|iPad|iPod)/.test(navigator.platform) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (ios) {
        var faces = {
          "-apple-system": '"SF Pro Text"',
          "system-ui": '"SF Pro Text"',
          "ui-sans-serif": '"SF Pro Text"',
          "ui-serif": '"New York"',
          "ui-monospace": '"SF Mono"',
          "ui-rounded": '"SF Pro Rounded"',
        };
        css = css.replace(
          /(?<=[\s,:])(-apple-system|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded)(?=\s*[,;}!]|\s*$)/gm,
          function (name) {
            return faces[name];
          },
        );
      }
      addStyle("textus-custom-theme", css);
      // The app's own colours (sidebar, background, accents) as the
      // frontend last derived them from this stylesheet in this appearance
      // - applyThemeChrome() in src/ui/tokens/palette.ts, which needs a
      // CSS engine to work them out, so they're remembered in ui-state.json
      // (ThemeChromeCache in src/platform/storage/ui-state-types.ts) rather than computed
      // here. Anything else: none, and the frontend applies them a moment
      // later as before.
      var chrome = (boot.uiState || {}).themeChrome;
      if (
        chrome &&
        chrome.id === settings.themeId &&
        chrome.dark === dark &&
        chrome.sourceLength === source.length &&
        typeof chrome.css === "string"
      )
        addStyle("textus-imported-chrome", chrome.css);
    }
    if (settings.customCss && String(settings.customCss).trim()) {
      addStyle("textus-user-css", String(settings.customCss));
      // promoteCustomProperties() in src/ui/theme/imported-theme.ts: the user's `--*`
      // beat the imported chrome's !important ones.
      var userSheet = document.getElementById("textus-user-css").sheet;
      if (userSheet) promote(userSheet.cssRules);
    }
  }

  try {
    // The document element can still be missing this early on some engines;
    // then the observer below applies the attributes as soon as it exists.
    var root = document.documentElement;
    if (root) apply(root);
    var styles =
      !!themeCss || !!(settings.customCss && String(settings.customCss).trim());
    if (root && !styles) return;
    if (styles && document.body) return addStyles();
    var observer = new MutationObserver(function () {
      if (!root && document.documentElement) {
        root = document.documentElement;
        apply(root);
      }
      if (root && (!styles || document.body)) {
        observer.disconnect();
        if (styles) addStyles();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  } catch {
    // A first-paint nicety only; the frontend applies everything anyway.
  }
};
