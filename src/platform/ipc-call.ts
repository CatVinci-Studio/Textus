import { isDesktopApp } from "./capabilities";
import { aiRequestsAllowed } from "./ai-gate";
import { TEXTUS_AI_OFF as AI_OFF } from "./bindings/ai";
import { IpcError, type BackendCommand } from "./backend";

/**
 * How a backend command (backend.ts) is called where calling it alone
 * isn't enough: AI commands refused while AI is off, desktop-only commands
 * answered on mobile.
 */

/** A command that sends something to an AI service, refused here while
 *  Textus AI is off: the backstop for an entry point that missed the switch. */
export function aiCommand<A extends unknown[], R>(
  run: ((...args: A) => Promise<R>) & Pick<BackendCommand, "command">,
  ...args: A
): Promise<R> {
  return aiRequestsAllowed()
    ? run(...args)
    : Promise.reject(new IpcError(run.command, AI_OFF));
}

/** A desktop-only command: answers `fallback` on iOS. */
export function desktopQueryCommand<A extends unknown[], R, F>(
  run: ((...args: A) => Promise<R>) & Pick<BackendCommand, "command">,
  fallback: F,
  ...args: A
): Promise<R | F> {
  return isDesktopApp ? run(...args) : Promise.resolve(fallback);
}

/** A desktop-only command with no answer to stand in for it on iOS. */
export function desktopActionCommand<A extends unknown[], R>(
  run: ((...args: A) => Promise<R>) & Pick<BackendCommand, "command">,
  ...args: A
): Promise<R> {
  return isDesktopApp
    ? run(...args)
    : Promise.reject(
        new IpcError(run.command, new Error("not available on this platform")),
      );
}
