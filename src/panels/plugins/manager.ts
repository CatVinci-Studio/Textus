import { grants } from "./grants";
import { fill } from "../../platform/i18n/fill";
import { explainError } from "../../platform/utils/error-explain";
import { logPluginError } from "./store/plugin-log";
import { version as APP_VERSION } from "../../../package.json";
import {
  plugins as pluginsIpc,
  type InstalledPlugin,
  type PluginsState,
} from "../../platform/ipc";
import { runCommand } from "../../ui/registry/commands";
import { showMessage } from "../../ui/controls/app-dialog";
import { commandRegistered, commandUnregistered } from "./dynamic-commands";
import type { PluginHost } from "./host/broker";
import type { CallOptions } from "./host/rpc";
import { within } from "./deadlines";
import { lazyModule } from "../../platform/lazy/lazy-module";
import { type PluginOrigin } from "./store/files";
import { type Permission } from "./store/manifest";
import type { PluginManifest } from "./store/manifest-types";
import {
  applyContributions,
  contributingPlugins,
  withdrawContributions,
  type ContributionDeps,
} from "./contributions/plugin-contributions";
import {
  releaseWebview,
  webview,
  webviewForKey,
  webviewState,
  type WebviewRecord,
} from "./views/webviews";
import { canRun, nextStatus } from "./store/lifecycle";
import {
  pluginMayRun,
  pluginName,
  pluginRecord,
  pluginsSnapshot,
  publish,
  update,
  windowInfo,
  type PluginRecord,
} from "./store/plugin-records";

/**
 * Every installed plugin and a developer's loaded folder, with its switch,
 * grants and contributions. Contributions register from the manifest when on;
 * code starts on first use, or at startup if it asks.
 */

import { compareNames } from "../../platform/utils/name-order";
import { fitsHere, pluginPlatform } from "./plugin-platform";
import { hosts, stopHost } from "./running-hosts";
import { pluginSetting, setPluginSetting } from "./plugin-setting-values";

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

function makeRecord(
  plugin: InstalledPlugin,
  state: PluginsState,
): PluginRecord {
  const { id, dir } = plugin;
  const origin: PluginOrigin = plugin.dev ? "dev" : "installed";
  const entry = state.plugins[id];
  const granted = (entry?.granted ?? []) as Permission[];
  // Read, its id held to its folder's, in Rust; none with the problem.
  const manifest = plugin.manifest as PluginManifest | null;
  if (manifest) {
    const compatible = fitsHere(manifest, plugin.needsTextus);
    return {
      id,
      origin,
      manifest,
      dir,
      granted,
      official: !!entry?.official,
      status: nextStatus(null, {
        type: "read",
        manifest: compatible ? "ok" : "incompatible",
        enabled: !!entry?.enabled,
      }),
      problem: compatible ? undefined : manifest.engine,
    };
  }
  return {
    id,
    origin,
    manifest: null,
    dir,
    granted,
    official: !!entry?.official,
    status: nextStatus(null, {
      type: "read",
      manifest: "broken",
      enabled: false,
    }),
    problem: plugin.problem ?? "",
  };
}

let loading: Promise<void> | null = null;

/** The same plugin, run the same way: nothing to withdraw or apply. */
const runsAlike = (a: PluginRecord, b: PluginRecord) =>
  a.dir === b.dir &&
  a.status === b.status &&
  a.granted.join() === b.granted.join() &&
  JSON.stringify(a.manifest) === JSON.stringify(b.manifest);

/** Reads every plugin and turns on those that are on. Once per window;
 *  `reload` reads them again (after an install, or another window's change)
 *  and changes only what differs: the window that made a change finds
 *  nothing left to do. */
export function loadPlugins(reload = false): Promise<void> {
  if (loading && !reload) return loading;
  loading = (async () => {
    let state: PluginsState;
    let installed: Awaited<ReturnType<typeof pluginsIpc.installed>>;
    try {
      [state, installed] = await Promise.all([
        pluginsIpc.state(),
        pluginsIpc.installed(),
      ]);
    } catch (err) {
      // Not "none installed": what runs keeps running, and the user hears.
      const t = windowInfo().strings();
      void showMessage(
        fill(t.pluginsReadFailed, { reason: explainError(err, t) }),
      );
      if (!pluginsSnapshot().loaded) publish({ loaded: true });
      return;
    }
    const records: PluginRecord[] = [];
    for (const p of installed) records.push(makeRecord(p, state));
    records.sort((a, b) => compareNames(pluginName(a), pluginName(b)));
    const was = pluginsSnapshot();
    const before = new Map(was.records.map((r) => [r.id, r]));
    const kept = (record: PluginRecord) => {
      const old = before.get(record.id);
      return (
        !!old &&
        canRun(old.status, was.allOn) &&
        canRun(record.status, state.allOn) &&
        runsAlike(old, record)
      );
    };
    const keep = new Set(records.filter(kept).map((r) => r.id));
    for (const id of contributingPlugins())
      if (!keep.has(id)) {
        stopHost(id);
        withdraw(id);
      }
    publish({ loaded: true, allOn: state.allOn, records });
    for (const record of records)
      if (canRun(record.status, state.allOn) && !keep.has(record.id))
        apply(record);
  })();
  return loading;
}

// Another window changed which plugins are on: read them again.
if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window)
  void import("../../platform/events").then(({ listenToAll }) =>
    listenToAll("plugins-changed", () => {
      if (loading) void loadPlugins(true);
    }),
  );

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

// The broker - the frame a plugin's code runs in and every call it makes -
// loads when the first plugin starts: a window with none on never does.
const brokerModule = lazyModule("plugin-broker", () => import("./host/broker"));

async function host(record: PluginRecord): Promise<PluginHost> {
  const { PluginHost } = await brokerModule.load();
  // Switched off while the host's code was loading: not started after all.
  if (!pluginMayRun(pluginRecord(record.id)))
    throw new Error(`${record.id} is turned off.`);
  let running = hosts.get(record.id);
  if (!running && record.manifest) {
    running = new PluginHost(
      {
        manifest: record.manifest,
        origin: record.origin,
        granted: record.granted,
      },
      {
        strings: () => windowInfo().strings(),
        language: () => windowInfo().language(),
        dark: () => windowInfo().dark(),
        appVersion: APP_VERSION,
        platform: pluginPlatform(),
        setting: async (id, key) => pluginSetting(id, key),
        setSetting: (id, key, value) => setPluginSetting(id, key, value),
        pickWithCommands: (items, query, placeholder) =>
          windowInfo().pickWithCommands?.(items, query, placeholder) ??
          Promise.resolve(null),
        runCommand: async (command, args, caller) => {
          const owner = pluginsSnapshot().records.find(
            (r) => pluginMayRun(r) && command.startsWith(`${r.id}.`),
          );
          // Another plugin reaches only the commands this one lists.
          if (
            owner &&
            caller !== owner.id &&
            !owner.manifest?.contributes.commands.some(
              (c) => c.command === command,
            )
          )
            throw new Error(`${command} isn't one of ${owner.id}'s commands.`);
          if (owner) return runPluginCommand(owner.id, command, args);
          if (!runCommand(command, args))
            throw new Error(`No command ${command}.`);
          return null;
        },
        offerPlugin: (caller, request) =>
          import("./store/open-offer").then((offer) =>
            offer.offerPlugin(caller, request, windowInfo().strings()),
          ),
        commandRegistered: (id, command, editor) =>
          commandRegistered(
            id,
            command,
            editor,
            (args) => void runPluginCommand(id, command, args),
          ),
        commandUnregistered,
        exportsOf: async (other) => {
          const target = pluginRecord(other);
          if (!pluginMayRun(target)) return null;
          const running = await host(target);
          await running.start();
          return running.exports;
        },
        callExport: async (other, name, args) => {
          const target = pluginRecord(other);
          if (!pluginMayRun(target)) throw new Error(`${other} is turned off.`);
          return (await host(target)).request("$callExport", { name, args });
        },
        failed: pluginFailed,
      },
    );
    hosts.set(record.id, running);
  }
  if (!running) throw new Error(`${record.id} can't run.`);
  return running;
}

async function pluginFailed(id: string, reason: string) {
  logPluginError(id, reason);
  const record = pluginRecord(id);
  if (!record || record.status !== "on") return;
  stopHost(id);
  withdraw(id);
  update(id, {
    status: nextStatus(record.status, { type: "fail" }),
    problem: reason,
  });
  await pluginsIpc.set(id, false, record.granted).catch(() => {});
  const t = windowInfo().strings();
  void showMessage(
    fill(t.pluginFailedNotice, { name: pluginName(record), reason }),
    {
      title: t.pluginsTitle,
      tone: "warning",
    },
  );
}

/** The plugin's record, once the window's first read of the plugins is
 *  done: a tab restored by a reload asks before that read ends. */
async function loadedRecord(id: string) {
  if (!pluginRecord(id) && loading) await loading;
  return pluginRecord(id);
}

/** Asks a plugin's code, starting it first; `needs` is the permission
 *  the call is for, if any. */
export async function askPlugin(
  id: string,
  method: string,
  params: unknown,
  needs?: Permission,
  options?: CallOptions,
): Promise<unknown> {
  const record = await loadedRecord(id);
  if (!pluginMayRun(record)) throw new Error(`${id} is turned off.`);
  if (needs && !grants(record.granted, needs))
    throw new Error(`${id} was not granted ${needs}.`);
  return (await host(record)).request(method, params, options);
}

export function runPluginCommand(
  id: string,
  command: string,
  args: unknown[],
): Promise<unknown> {
  return askPlugin(id, "$executeCommand", { command, args });
}

/** Runs a tool the plugin gave Textus AI, starting it first. */
export function runPluginAiTool(
  id: string,
  name: string,
  args: unknown,
): Promise<unknown> {
  return askPlugin(id, "$callAiTool", { name, arguments: args }, "ai.tools");
}

/** Asks the plugin to fill a webview: a sidebar tab's or a view's panel,
 *  a custom editor, a settings page. */
export async function resolveWebview(
  record: WebviewRecord,
  target: {
    view?: string;
    viewType?: string;
    state?: unknown;
    target?: unknown;
    codeBlock?: CodeBlockSeen;
  },
  signal?: AbortSignal,
): Promise<void> {
  const registeredBy = within("register").deadline;
  const plugin = await loadedRecord(record.plugin);
  if (!pluginMayRun(plugin)) throw new Error(`${record.plugin} is turned off.`);
  const running = await host(plugin);
  // Gone while the plugin started: drawn now, nothing would let it go.
  if (!webview(record.id)) return;
  if (record.kind === "editor")
    await running.request(
      "$resolveFileEditor",
      {
        viewType: target.viewType,
        webview: record.id,
        path: record.resource,
        target: target.target ?? null,
        registeredBy,
      },
      { signal },
    );
  else if (record.kind === "settings")
    await running.request("$resolveSettingsPage", { webview: record.id });
  else if (record.kind === "codeBlock")
    await running.request("$renderCodeBlock", {
      webview: record.id,
      ...target.codeBlock,
    });
  else
    await running.request(
      "$resolveWebview",
      {
        view: target.view,
        webview: record.id,
        state: webviewState(record.key) ?? target.state ?? null,
        registeredBy,
      },
      { signal },
    );
}

/** A code block as its plugin is shown it (textus CodeBlock). */
export interface CodeBlockSeen {
  language: string;
  source: string;
  /** What follows the language on the fence, read (parseFenceMeta). */
  meta: Record<string, string>;
  path: string | null;
  block: string;
}

/** A drawn code block's source or fence meta changed (CodeBlock.onDidChange). */
export function codeBlockChanged(
  record: WebviewRecord,
  seen: Pick<CodeBlockSeen, "source" | "meta" | "block">,
): void {
  hosts
    .get(record.plugin)
    ?.notify("$codeBlockChanged", { webview: record.id, ...seen });
}

/** A file editor already open in tab `tabId` asked to show a place
 *  (OpenFile.onDidRequestReveal). */
export function revealInPluginTab(tabId: string, target: unknown): void {
  const record = webviewForKey(`tab:${tabId}`);
  if (record)
    hosts
      .get(record.plugin)
      ?.notify("$revealFile", { webview: record.id, target });
}

/** A webview's frame message, for its plugin's code. */
/** Passes a page's message to its plugin; settles once the plugin has
 *  handled it. */
export function webviewMessage(id: string, message: unknown): Promise<void> {
  const record = webview(id);
  const plugin = record && pluginRecord(record.plugin);
  if (!record || !pluginMayRun(plugin)) return Promise.resolve();
  return host(plugin)
    .then((running) =>
      running.request("$webviewMessage", { webview: id, message }),
    )
    .then(
      () => {},
      () => {},
    );
}

export function disposeWebview(id: string): void {
  releaseWebview(id, (record) =>
    hosts.get(record.plugin)?.notify("$webviewDisposed", { webview: id }),
  );
}

// ---------------------------------------------------------------------------
// Contributions
// ---------------------------------------------------------------------------

const contributionDeps: ContributionDeps = {
  runPluginCommand,
  start: async (id) => {
    const record = pluginRecord(id);
    if (pluginMayRun(record)) await (await host(record)).start();
  },
};

/** A plugin's contributions in; its code starts on first use. */
export function apply(record: PluginRecord) {
  applyContributions(record, contributionDeps);
}

/** A plugin's contributions out. */
export function withdraw(id: string) {
  withdrawContributions(id);
}
