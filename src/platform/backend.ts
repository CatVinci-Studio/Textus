import { errorText } from "./utils/error-text";
import { commands as aiCommands } from "./bindings/ai";
import { commands as aiAgentCommands } from "./bindings/ai-agent";
import { commands as aiMemoryCommands } from "./bindings/ai-memory";
import { commands as aiPaperCommands } from "./bindings/ai-paper";
import { commands as aiProjectCommands } from "./bindings/ai-project";
import { commands as aiSkillsCommands } from "./bindings/ai-skills";
import { commands as appCommands } from "./bindings/app";
import { commands as authCommands } from "./bindings/auth";
import { commands as exportCommands } from "./bindings/export";
import { commands as fileCommands } from "./bindings/files";
import { commands as pluginCommands } from "./bindings/plugins";
import { commands as pluginAccessCommands } from "./bindings/plugin-access";
import { commands as scheduleCommands } from "./bindings/schedule";
import { commands as settingsCommands } from "./bindings/settings";
import { commands as windowCommands } from "./bindings/window";

/**
 * The way to Rust: every backend command as a function generated from its
 * Rust signature (bindings/, `npm run bindings`), in the groups the backend
 * has. Nothing calls a command by its name in a string; the phone's own
 * file plugin, which Swift and Kotlin answer, is native-files.ts, and the
 * few commands that answer raw bytes are backend-bytes.ts.
 */

/** A rejected command with the name of the command that failed. */
export class IpcError extends Error {
  readonly command: string;
  readonly cause: unknown;
  constructor(command: string, cause: unknown) {
    super(`${command}: ${errorText(cause)}`);
    this.name = "IpcError";
    this.command = command;
    this.cause = cause;
  }
}

type Generated = (...args: never[]) => Promise<unknown>;
// A command answering `Result<(), _>` is generated as answering `null`,
// one answering `()` as `void`; both are nothing to the caller.
type Answer<F extends Generated> = [Awaited<ReturnType<F>>] extends [null]
  ? void
  : Awaited<ReturnType<F>>;
/** A generated command as it is called: failing with an IpcError, and
 *  knowing its own name. */
export type BackendCommand<F extends Generated = Generated> = ((
  ...args: Parameters<F>
) => Promise<Answer<F>>) & { readonly command: string };

type Group<T> = {
  [K in keyof T]: T[K] extends Generated ? BackendCommand<T[K]> : never;
};

function group<T extends Record<string, Generated>>(commands: T): Group<T> {
  const out: Record<string, BackendCommand> = {};
  for (const [name, run] of Object.entries(commands)) {
    const call = async (...args: never[]) => {
      try {
        return await run(...args);
      } catch (err) {
        throw new IpcError(name, err);
      }
    };
    out[name] = Object.assign(call, { command: name }) as BackendCommand;
  }
  // cast: built key by key above, which a mapped type can't follow
  return out as unknown as Group<T>;
}

export const backend = {
  /** Documents and folders: reading, writing, the tree, links, drafts. */
  files: group(fileCommands),
  /** The windows: what one opens with, tabs between them, the menu bar. */
  window: group(windowCommands),
  /** What is kept between runs: settings, conversations, themes. */
  settings: group(settingsCommands),
  /** Textus AI, and the accounts and keys it runs on. */
  ai: group({
    ...aiCommands,
    ...aiAgentCommands,
    ...aiMemoryCommands,
    ...aiPaperCommands,
    ...aiProjectCommands,
    ...aiSkillsCommands,
    ...authCommands,
  }),
  /** Plugins: installing, what each may reach, its scheduled jobs. */
  plugins: group({
    ...pluginCommands,
    ...pluginAccessCommands,
    ...scheduleCommands,
  }),
  /** Export: the save dialog, Pandoc, the native PDF. */
  export: group(exportCommands),
  /** The app itself: updates, the system, links, the command line. */
  app: group(appCommands),
};
