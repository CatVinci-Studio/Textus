import { grants } from "../grants";
import { guarded } from "../api-permissions";
import { FrameHost } from "./frame-host";
import { within, type Budget } from "../deadlines";
import { hostDocument } from "./host-document";
import { fileHandlers } from "./broker-files";
import { scheduleHandlers } from "./broker-schedule";
import { type BrokerDeps, type PluginRuntimeInfo } from "./broker";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";
import { isDeadline } from "./rpc";
import { readPluginFile } from "../store/files";
import { logPluginError, logPluginMessage } from "../store/plugin-log";
import type { AppState } from "../../../platform/ipc-schedule";

/**
 * One run of a plugin's background code: a sandboxed frame of its own with
 * the manifest's `background` file, the restricted calls, its export of the
 * job's `run` name called, then the frame removed - after 30 seconds
 * whatever it is doing. The plugin's main code isn't started for it.
 */

/** The calls background code may make, by their prefix: its files, the
 *  network, its storage and secrets. */
const ALLOWED = ["files.", "net.", "store.", "secrets."];
/** Of those, the ones that hook into a window's saving. */
const WINDOW_ONLY = new Set(["files.willSave", "export.willExport"]);

export interface BackgroundRun {
  info: PluginRuntimeInfo;
  /** The job's id and the export it runs. */
  job: string;
  run: string;
  due: number;
  /** The folder open when the job was set (files.read only). */
  root: string | null;
  env: {
    language: string;
    appVersion: string;
    platform: string;
    theme: "light" | "dark";
    appState: AppState;
  };
  /** One of the plugin's settings. */
  setting(key: string): Promise<unknown>;
}

/** What background code can't reach throws, should a call get here. */
const noWindow = new Proxy({} as BrokerDeps, {
  get: () => () => {
    throw new Error("Not available in background code.");
  },
});

function scopeOf(run: BackgroundRun): PluginScope {
  const id = run.info.manifest.id;
  const need: PluginScope["need"] = (permission) => {
    if (!grants(run.info.granted, permission))
      throw new Error(`${id} was not granted ${permission}.`);
  };
  return {
    id,
    info: run.info,
    deps: noWindow,
    name: () => run.info.manifest.name,
    t: () => noWindow.strings(),
    manifest: () => run.info.manifest,
    need,
    folder: () => run.root,
    root: () => {
      need("files.read");
      if (!run.root) throw new Error("The job was set with no folder open.");
      return run.root;
    },
    ownWebview: () => {
      throw new Error("Background code has no webviews.");
    },
    readOwnFile: (rel) => readPluginFile(id, run.info.origin, rel),
    request: () => Promise.reject(new Error("No such call.")),
    event: () => {},
  };
}

export function backgroundHandlers(run: BackgroundRun) {
  const scope = scopeOf(run);
  return guarded(backgroundMethods(run, scope), scope.need);
}

function backgroundMethods(run: BackgroundRun, scope: PluginScope) {
  const files = Object.fromEntries(
    Object.entries(fileHandlers(scope)).filter(
      ([name]) =>
        ALLOWED.some((prefix) => name.startsWith(prefix)) &&
        !WINDOW_ONLY.has(name),
    ),
  );
  return {
    "host.error": withParams({ message: "unknown" }, ({ message }) =>
      logPluginError(scope.id, String(message ?? "error")),
    ),
    log: withParams(
      { level: "unknown", message: "unknown" },
      ({ level, message }) =>
        logPluginMessage(
          scope.id,
          level === "error" || level === "warn" ? level : "info",
          String(message ?? ""),
        ),
    ),
    // Background code hears no events: it runs and ends.
    "events.subscribe": () => {},
    "plugin.readFile": withParams({ path: "string" }, ({ path }) =>
      scope.readOwnFile(path),
    ),
    "settings.get": withParams({ key: "string" }, ({ key }) =>
      run.setting(key),
    ),
    ...files,
    ...scheduleHandlers(scope),
    "app.state": () => run.env.appState,
  };
}

/** Runs the job's export; rejects when it throws or takes too long. */
export async function runBackground(
  run: BackgroundRun,
  budget: Budget = "job",
): Promise<void> {
  const { manifest, origin } = run.info;
  if (!manifest.background)
    throw new Error(`${manifest.id} has no background code.`);
  const code = new TextDecoder().decode(
    await readPluginFile(manifest.id, origin, manifest.background),
  );
  const host = new FrameHost(
    hostDocument(code, true),
    manifest.id,
    backgroundHandlers(run),
    () => ({
      env: {
        pluginId: manifest.id,
        pluginVersion: manifest.version,
        ...run.env,
        l10n: manifest.l10n,
      },
    }),
  );
  // The job's time counts from here: its page's loading is part of it.
  const { deadline } = within(budget);
  try {
    const endpoint = await host.ready;
    await endpoint
      .call(
        "$runJob",
        { job: run.job, run: run.run, due: run.due },
        { deadline },
      )
      .catch((err: unknown) => {
        throw isDeadline(err)
          ? new Error(`${manifest.id}'s ${run.run} took too long`)
          : err;
      });
  } finally {
    host.remove();
  }
}
