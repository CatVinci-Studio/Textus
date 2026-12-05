import {
  isAndroidPlatform,
  isDesktop,
  isIOSPlatform,
  isLinuxPlatform,
  isMacPlatform,
  isWindowsPlatform,
} from "./os";

/**
 * What this build can do: the one place the desktop/iOS split is decided on
 * the frontend. Flags false on iOS stand for Rust APIs behind `#[cfg(desktop)]`.
 */

/** The online demo (`npm run build:demo`): the app in a plain web page, a
 *  stand-in backend whose files live in the browser (src/web/). The desktop
 *  app on every device, less what a web page can't do; narrow, it takes the
 *  phone's layout (platform/phone-layout.ts). */
export const isWebDemo = import.meta.env.MODE === "demo";
/** On in the app, off in the demo: features the demo shows only as
 *  "available in the app". */
const inApp = !isWebDemo;

/** macOS, Windows or Linux - Rust's `cfg(desktop)`. */
export const isDesktopApp = isDesktop() || isWebDemo;
/** The iPhone and iPad app; a phone's browser running the demo is none. */
export const isIOSApp = isIOSPlatform() && inApp;
const isAndroidApp = isAndroidPlatform() && inApp;
/** iOS or Android: one webview, touch first; its layout is the desktop's
 *  on a tablet and the phone's on a narrow screen (usePhoneLayout). */
export const isMobileApp = isIOSApp || isAndroidApp;

/** The layout follows the width: the phone's when narrow. The apps on a
 *  phone or tablet, and the demo, which a page may show at a phone's width. */
export const layoutFollowsWidth = isMobileApp || isWebDemo;

/** Two fingers' pinch comes only as touches: Android's web view sends no
 *  gesture events and no ctrl+wheel for it (engine/controls/pinch-input.ts). */
export const pinchFromTouches = isAndroidApp;

/** The caret is placed only as the selection changes, so text zoomed
 *  under it leaves it behind (iOS's WebKit; app/useZoom.ts's caretAgain). */
export const caretStaysWhereTextWas = isIOSApp;

/** A system Back (Android's button or gesture), which the page answers
 *  first (mobile/back.ts); kept off the edge a swipe opens the sidebar from
 *  (mobile/usePushedSidebar.ts). */
export const hasSystemBack = isAndroidApp;

/** A command's request body reaches Rust as it is (bytes): not on
 *  Android, whose webview can't read a request's body, so Tauri sends JSON
 *  there and bytes go as base64 (commands/fs.rs `body_bytes`). */
export const rawRequestBody = !isAndroidApp;

/** The system may make the page anew without a reload (Android, when a
 *  font or display size changes), with an empty sessionStorage: the app's
 *  process keeps the window's tabs (document/reload-tabs.ts). */
export const pageRemadeInPlace = isAndroidApp;

/** More than one OS window, and windows as something the app manages
 *  (title, close, size, session restore). iOS has one fixed webview. */
export const canUseWindows = isDesktopApp && inApp;

/** A menu bar and everything that arrives through it. */
export const hasAppMenu = isDesktopApp;

/** The page runs in a real Tauri window. Read as this module loads, before
 *  the dev shim (dev/tauri-shim.ts) stands in for Tauri in a plain browser,
 *  which has no menu bar of its own. */
const inTauriWindow =
  inApp && typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** The menu bar is the OS's own (macOS), so it gets UI-language labels sent
 *  and takes its keys (⌘Z) before the page. */
export const hasNativeMenuBar =
  isDesktopApp && isMacPlatform() && inTauriWindow;

/** Tabs dragged out of one window into another, or into a new one, with
 *  the window following the pointer: macOS and Windows give the global
 *  cursor and window positions this needs. Linux, Wayland above all,
 *  doesn't. */
export const canDragTabsBetweenWindows =
  canUseWindows && (isMacPlatform() || isWindowsPlatform());

/** Rows of the file tree dragged out of the window as real files, to a
 *  file manager or any other app: the system's own drag. */
export const canDragFilesOut = isDesktopApp && inApp;

/** Web page tabs as a native webview over the tab. GTK can't place a second
 *  webview, so Linux keeps the framed page. */
export const hasNativeWebPages = isDesktopApp && inApp && !isLinuxPlatform();

/** The Agent conversation popped out into its own OS window. */
export const canDetachChat = canUseWindows;

/** Toggling OS fullscreen (zen mode, View > Toggle Full Screen). */
export const canToggleFullscreen = isDesktopApp && inApp;

/** The self-updater. iOS updates come from the App Store. */
export const canAutoUpdate = isDesktopApp && inApp;

/** File > Export as PDF, through each webview's PDF backend: iOS's is the
 *  Mac's WebKit one. */
export const canExportPdf = (isDesktopApp && inApp) || isIOSApp;

/** Export through pandoc, an external process iOS can't spawn. */
export const canExportWithPandoc = isDesktopApp && inApp;

/** Showing a file or folder in Finder/Explorer/the file manager. */
export const canRevealInFileManager = isDesktopApp && inApp;

/** A picker for an image file: on iOS, Files' pick read through the native
 *  plugin (image-store's fileImage). */
export const canPickImageFile = (isDesktopApp && inApp) || isIOSApp;

/** Settings › Plugins › Install from File: a package picked on the
 *  desktop, or in Files on iOS. */
export const canInstallPluginFile = (isDesktopApp && inApp) || isIOSApp;

/** Load Plugin Folder and the scripts folder: a folder the app watches,
 *  on the desktop. */
export const canPickPluginFolder = isDesktopApp && inApp;

/** Files dragged in from another app arrive as their contents, with no
 *  paths (an iPad's HTML5 drop), not as the desktop's drop of paths. */
export const filesDropAsContents = isIOSApp;

/** Files from a file manager can be let go on the file tree's folders,
 *  copied in: a phone's or an iPad's drags never reach the tree. */
export const canDropFilesIntoTree = isDesktopApp && inApp;

/** A folder picker: the dialog plugin's on desktop, Files' on iOS. */
export const canPickFolder = (isDesktopApp && inApp) || isIOSApp;

/** File > Open Folder: on a phone, a folder picked in the system's picker
 *  (iOS opens its scope for the session; Android's is walked through the
 *  plugin, platform/scoped-folder.ts). */
export const canOpenFolder = isDesktopApp || isMobileApp;

/** Settings' "install the `textus` terminal command". */
export const canInstallCliCommand = isDesktopApp && inApp;

/** Moving files to the Trash: iOS's is the Files app's Recently Deleted. */
export const canTrashFiles = isDesktopApp || isIOSApp;

/** The Trash reached through the native plugin, not Rust's. */
export const trashesNatively = isIOSApp;

/** Settings' "Default Markdown editor". iOS has no default app to set. */
export const canSetDefaultEditor = isDesktopApp && inApp;

/** The phone menu's Documents list: iOS's own folder of documents; Android
 *  opens files and folders through the system's pickers instead. */
export const hasDocumentsList = isIOSApp;

/** A tap's light haptic (a tab picked up): both phones' plugins give one. */
export const canHaptic = isMobileApp;

/** Textus AI at all: not on iOS, which goes through App Review without it.
 *  Off, the master switch stays off (settings-normalise.ts) and the AI
 *  lessons, Settings page and chat history go with it. */
export const hasTextusAi = !isIOSApp;

/** Signing in to an AI provider (an account, a key, an endpoint of one's
 *  own): a sign-in comes back to a local port and a key is kept by the
 *  system, which a web page has neither of. */
export const canSignInToProviders = inApp;

/** The plugin and skill markets' installs: plugins run on the backend
 *  (cloud sync among them). */
export const canInstallFromMarket = inApp;

/** Web search, pictures made by AI, and the external agents (Claude Code,
 *  Codex): the demo's AI runs only its one-click actions. */
export const canSearchWeb = inApp;
export const canGenerateImages = inApp;
export const canRunExternalAgents = inApp;

/** The first launch's language welcome and guided tour: the demo opens
 *  straight on its sample, in the browser's language, inside a page that
 *  already says what Textus is. */
export const hasFirstRunWelcome = inApp;
