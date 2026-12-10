import type { AppState } from "./bindings/schedule";
import type * as Schedule from "./bindings/schedule";
import { isDesktopApp } from "./capabilities";
import { backend, IpcError, type BackendCommand } from "./backend";

// Not in ipc.ts: only plugins' schedule code loads these, after startup.
export type JobSpec = Schedule.JobSpec_Deserialize;
export type ScheduledJob = Schedule.ScheduledJob_Serialize;
export type JobRun = Schedule.JobRun_Serialize;
export type NotificationSpec = Schedule.NotificationSpec_Deserialize;
export type { AppState };

/** A scheduling command away from the desktop: `fallback`, or a refusal
 *  without one. */
function desktop<A extends unknown[], R>(
  run: ((...args: A) => Promise<R>) & Pick<BackendCommand, "command">,
  fallback: { value: R } | null,
  ...args: A
): Promise<R> {
  if (isDesktopApp) return run(...args);
  return fallback
    ? Promise.resolve(fallback.value)
    : Promise.reject(
        new IpcError(run.command, new Error("not available on this platform")),
      );
}

/** Plugins' scheduled jobs, notifications and background runs, kept and
 *  fired by Rust (src-tauri/src/schedule/). Desktop only. */
export const schedule = {
  set: (id: string, jobId: string, job: JobSpec, root: string | null) =>
    desktop(backend.plugins.schedule_set, null, id, jobId, job, root),
  clear: (id: string, jobId: string) =>
    desktop(backend.plugins.schedule_clear, { value: false }, id, jobId),
  list: (id: string) =>
    desktop(backend.plugins.schedule_list, { value: [] }, id),
  /** The background runs waiting for this window. */
  takeRuns: () => desktop(backend.plugins.schedule_take_runs, { value: [] }),
  /** The hidden background window ran what it took. */
  hostIdle: () =>
    desktop(backend.plugins.background_host_idle, { value: undefined }),
  notify: (id: string, notification: NotificationSpec, root: string | null) =>
    desktop(backend.plugins.notify_show, null, id, notification, root),
  /** The file a clicked notification opens, once. */
  takeNotificationOpen: () =>
    desktop(backend.plugins.notify_take_open, { value: null }),
  appState: () =>
    desktop(backend.plugins.app_state, { value: "active" as AppState }),
};
