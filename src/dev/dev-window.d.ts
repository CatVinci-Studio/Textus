// What a development or test build puts on `window`, typed once: the dev
// shim's inputs and records (src/dev/tauri-shim.ts), the probes a few
// modules install when `import.meta.env.DEV`, and the boot state a test
// writes. A release build has none of them, so each is optional unless the
// dev shim always installs it before any test runs. src/ and e2e/ both read
// this file (tsconfig.node.json lists it); a spec's own scratch values are
// typed in e2e/window.d.ts.
import type { EditorView } from "prosemirror-view";
import type { NativeViewport } from "../platform/native-viewport";

/** A command the dev shim was asked to run, with its arguments. */
interface DevInvokeCall {
  cmd: string;
  [argument: string]: unknown;
}

/** Tauri's door to the backend, as the runtime or the dev shim puts it up.
 *  Methods, so a stand-in may take narrower arguments. */
interface TauriInternals {
  invoke(cmd: string, args?: object, options?: unknown): Promise<unknown>;
  convertFileSrc?(path: string, protocol?: string): string;
  [part: string]: unknown;
}

/** The dev shim's settings and UI-state store (`window.__devStorage`). */
interface DevStorage {
  settings: Record<string, unknown>;
  rev: number;
  patches: Record<string, unknown>[];
  uiState: Record<string, unknown>;
  log: string[];
  [part: string]: unknown;
}

/** One scroller's writes in one frame (dev/scroll-writes.ts counts them). */
export interface FrameWrites {
  frame: number;
  scroller: string;
  count: number;
  /** Who wrote, in order: the first stack frame outside the counter. */
  writers: string[];
}

export interface ScrollWriteReport {
  frames: FrameWrites[];
  /** The most writes any one scroller took in one frame. */
  maxPerFrame: number;
  /** Writes by writer over the whole recording. */
  byWriter: Record<string, number>;
}

export interface ScrollWrites {
  start(): void;
  stop(): ScrollWriteReport;
}

/** One holder's size in the memory table (utils/memory-table.ts). */
interface HolderSize {
  entries: number;
  chars?: number;
  bytes?: number;
}

declare global {
  interface Window {
    // The boot state a test writes before the page loads (storage/boot.ts
    // parses it); `__devLiveSettings` stands in for settings saved since.
    __BOOT__?: unknown;
    __devLiveSettings?: Record<string, unknown>;

    // Installed by the dev shim on every dev page, Tauri's own globals
    // among them: the runtime, and each callback parked under `_<id>`.
    __TAURI_INTERNALS__?: TauriInternals;
    [callback: `_${number}`]: ((response: unknown) => void) | undefined;
    __devEmitTauriEvent: (event: string, payload?: unknown) => void;
    __devListening: (event: string) => boolean;
    __devStorage?: DevStorage;
    __devRelease?: (cmd: string) => void;

    // A disk in memory: documents by path, and what the shim did with them.
    __devFs?: Record<string, string>;
    __devFiles?: Record<string, string>;
    __devBinaryFiles?: Record<string, string>;
    __devFsTimes?: Record<string, number>;
    __devFileMtimes?: Record<string, number>;
    __devMtimes?: Record<string, number>;
    __devIgnored?: string[];
    __devPictureSizes?: Record<string, unknown>;
    __devKeptPictures?: Record<string, unknown>;
    __devOwnNotes?: Record<string, string>;
    __devUndoFiles?: Record<string, string[]>;
    __devTrash?: Record<string, unknown>;
    __devTrashed?: string[];
    __devNoTrash?: boolean;
    __devRecents?: unknown;

    // Pickers' and dialogs' answers.
    __devPickFolder?: string | null;
    __devPickPluginFolder?: string;
    __devSavePick?: string | null;
    __devCssPick?: string | null;
    __devDragShift?: boolean;
    __devSystem?: Record<string, string>;

    // Commands: canned answers, the record of calls, held answers.
    __devInvokeResults?: Record<string, unknown>;
    __devInvokeCalls?: DevInvokeCall[];
    __devHeld?: Record<string, unknown[]>;
    /** The AI's replies stay running before their end while set. */
    __devReplyHeld?: boolean;
    __devLinks?: unknown[];
    __devNewWindows?: unknown[];
    __devStorageLatency?: number;
    __devHttp?: Record<string, { status?: number; body: string }>;
    __devHttpLog?: { url: string; method: string; body: string | null }[];

    // Plugins, the catalog, themes, skills, schedules, the AI.
    __devPlugins?: Record<string, unknown>[];
    __devPluginState?: unknown;
    /** Each plugin's stored values and files, by "<id>|<scope>|<root>". */
    __devPluginStore?: Record<
      string,
      { kv: Record<string, unknown>; files: Record<string, string> }
    >;
    __devPluginStamps?: Record<string, number>;
    __devStampReads?: number;
    __devPluginUris?: string[];
    __devPluginExports?: unknown[];
    __devPendingPluginCommand?: string | null;
    __devCatalogStats?: Record<string, object>;
    __devCatalogManifests?: Record<string, object>;
    __devCatalogInstalled?: string[];
    __devCatalogOlder?: string[];
    __devCatalogFails?: string;
    __devCatalogCache?: unknown;
    __devCatalogSkills?: unknown[];
    __devInstalledSkills?: string[];
    __devSkills?: unknown;
    __devSchedule?: unknown;
    __devThemeSeed?: Record<string, string>;
    __devThemeFiles?: unknown;
    __devThemeGallery?: unknown;
    __devChatHistory?: unknown;
    __devAiTools?: unknown;
    __devAiToolResults?: Record<string, unknown>;
    __devAgentCalls?: unknown[];

    // Probes the app installs in a development build.
    __pmView?: EditorView;
    __scrollWrites?: ScrollWrites;
    __devDwelling?: () => boolean;
    __textusMemory?: () => Record<string, HolderSize>;
    // The mobile apps set this in every build (platform/native-viewport.ts
    // declares it there too); listed here so e2e sees it.
    __textusNative?: NativeViewport;
    __devFrameMoving?: () => boolean;
    __devAtRest?: (scroller: Element) => Promise<void>;
    /** src/utils/timing.ts, the app's product timings. */
    __devTiming?: Record<string, number>;
    __devOpenDocument?: (path: string) => void;
    __livePinch?: { frames: number[]; pictures: number };
    __loadedModules?: () => string[];
  }
}

export {};
