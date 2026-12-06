import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import { lazyComponent } from "./lazy/lazy-component";
import { loadSettings, SettingsProvider } from "./prefs/SettingsContext";
import { AppearanceSync } from "./theme/apply-appearance";
import { loadLocale } from "./i18n/strings";
import { lazyModule, startWarming } from "./lazy/lazy-module";
import { installDevTauriShim } from "./dev/tauri-shim";
import { installScrollWriteCounter } from "./dev/scroll-writes";
import * as timing from "./utils/timing";
import { installMemoryTable } from "./utils/memory-table";
import { installPolyfills } from "./utils/polyfills";
import { watchMemory } from "./app/watch-memory";
import { publishWindowChrome } from "./platform/window-chrome";
import { holdSheetsWhileRestoring } from "./document/first-tab";
import { showsStartPage, type DocTab } from "./document/doc-tabs";
import { windowTabs } from "./engine/layout/store";
import { startPageModule } from "./app/start-page-module";
import { WindowEdges, WindowOutline } from "./app/frame/WindowEdges";
import { Overlay } from "./engine/controls/Overlay";
import { installWebviewGuards } from "./engine/controls/webview-guards";
import { installKeyRouter } from "./utils/keys/key-router";
import { installLinkGuard } from "./app/link-guard";
import { installTextFieldMenu } from "./engine/controls/text-field-menu";
import { installScrollReveal } from "./engine/controls/scroll-reveal";
import { restoreFolderAccess } from "./platform/native-files";
import { installMobileViewport } from "./platform/mobile-viewport";
import { installBack } from "./mobile/back";
import { markEngineQuirks } from "./engine/controls/engine-quirks";
import { flushWhenHidden, onWriteFailed } from "./storage/pending-writes";
import { currentStrings } from "./i18n/current";
import { exposePluginApiForDevelopment } from "./plugin-api";
import "./mobile/styles/index.css";
import { watchErrors } from "./app/report/recent-errors";
import { watchInput } from "./app/report/input-trail";
import { AppErrorBoundary } from "./app/report/AppErrorBoundary";
import { WebViewTooOld } from "./app/report/WebViewTooOld";
import { tooOldAndroidWebView } from "./platform/old-webview";

installPolyfills();
installDevTauriShim();
if (import.meta.env.DEV) {
  installScrollWriteCounter();
  installMemoryTable();
  // The tests move the app's timers on by the app's own lengths.
  window.__devTiming = { ...timing };
}
// First of the window's listeners: the keys go through the router before
// anything else hears them.
installKeyRouter(!import.meta.env.DEV);
installWebviewGuards();
installLinkGuard();
installTextFieldMenu();
installScrollReveal();
// Held-back storage writes go out when iOS sends the app to the background.
flushWhenHidden();
// A write that fails is said once: what changes then lasts only this session.
const stopTelling = onWriteFailed(() => {
  stopTelling();
  void import("./engine/controls/notices").then(({ showNotice }) =>
    showNotice(currentStrings().settingsNotSaved, { tone: "warning" }),
  );
});
// iOS: reopen the folders picked in earlier sessions (a no-op elsewhere).
void restoreFolderAccess().catch(() => {});

// Before the first render: correcting it afterwards would paint the title row
// at the macOS traffic-light inset for a frame on every Windows launch.
publishWindowChrome();
installMobileViewport();
installBack();
markEngineQuirks();
// The plugin API draft, on the window in a development build.
exposePluginApiForDevelopment();

// Which view this window is. One bundle serves both, rather than a second
// build target and copy of the shared providers.
const view = new URLSearchParams(window.location.search).get("view");

// The detached chat's own view, loaded only in that window.
const ChatWindowApp = lazyComponent(
  lazyModule("chat-window", () => import("./app/ChatWindowRoot")),
  (m) => m.ChatWindowRoot,
);

// A plugin's floating view over the desktop, in a window of its own.
const FloatingWindowApp = lazyComponent(
  lazyModule(
    "floating-window",
    () => import("./plugins/views/FloatingWindowApp"),
  ),
  (m) => m.FloatingWindowApp,
);

// For Help > Report a Problem, from the first moment.
watchErrors();
watchInput();

if (view === "background") {
  // The hidden window Rust opens to run plugins' background code draws
  // nothing: it runs what is waiting and is closed.
  void import("./plugins/background/background-host-page").then((m) =>
    m.runBackgroundHost(),
  );
} else {
  // A document window opening documents shows none of the blank one first.
  if (!view) holdSheetsWhileRestoring(() => startPageModule.load());
  // The UI's language loads first, so the first frame is already in it; one
  // that fails to load shows in English. So does the start page, when the
  // window opens on it.
  const startPage =
    !view && windowTabs<DocTab>().some(showsStartPage)
      ? startPageModule.load().catch(() => {})
      : null;
  void Promise.all([
    loadLocale(loadSettings().language).catch(() => {}),
    startPage,
  ]).then(() => {
    const root = ReactDOM.createRoot(
      document.getElementById("root") as HTMLElement,
    );
    const oldWebView = tooOldAndroidWebView();
    if (oldWebView) {
      root.render(<WebViewTooOld version={oldWebView} />);
      return;
    }
    root.render(
      <React.StrictMode>
        <AppErrorBoundary>
          <SettingsProvider>
            <AppearanceSync />
            {view === "floating" ? (
              <Suspense fallback={null}>
                <FloatingWindowApp />
              </Suspense>
            ) : view === "chat" ? (
              <Suspense fallback={null}>
                <ChatWindowApp />
              </Suspense>
            ) : (
              <App />
            )}
            {/* The window's own frame, over every layer: its outline, then
                the edges it is resized by. */}
            {view !== "floating" && (
              <Overlay layer="edges">
                <WindowOutline />
                <WindowEdges />
              </Overlay>
            )}
          </SettingsProvider>
        </AppErrorBoundary>
      </React.StrictMode>,
    );
    // The parts likely to be opened next load once the window is idle.
    startWarming();
    // Caches and idle views are given back once the window is left alone,
    // and as much is kept as the machine's memory allows.
    watchMemory();
  });
}
