import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMANDS } from "../../platform/commands/command-table";
import { FAMILY_EVENTS } from "../../platform/menu-events";
import {
  appCommands,
  commands,
  registerCommand,
  runAppCommand,
  runCommand,
} from "../../ui/registry/commands";
import { RUNNERS, runnerOf, type CommandHandlers } from "./runners";
import { registerAppCommands } from "./useAppCommands";

// cast: a runner asks for only the handlers it uses; each test gives those.
const handlers = (some: Partial<CommandHandlers>) => some as CommandHandlers;

let remove = () => {};
afterEach(() => remove());

describe("the runner table", () => {
  it("has one runner for every command of the table, and none else", () => {
    const ids = COMMANDS.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(runnerOf(id), id).toBeDefined();
    for (const name of Object.keys(RUNNERS))
      if (!name.endsWith(":")) expect(ids, name).toContain(name);
  });

  it("has a runner for every family the backend sends", () => {
    for (const [prefix] of FAMILY_EVENTS)
      expect(RUNNERS[prefix], prefix).toBeDefined();
  });

  it("runs a command by its name, a family's with the rest of the id", () => {
    const onOpenSettings = vi.fn();
    const openFolder = vi.fn();
    remove = registerAppCommands(() =>
      handlers({ onOpenSettings, openFolder }),
    );
    expect(runAppCommand("settings")).toBe(true);
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(runAppCommand("recent-folder:/notes")).toBe(true);
    expect(openFolder).toHaveBeenCalledWith("/notes");
    expect(runAppCommand("no-such-command")).toBe(false);
  });

  it("keeps the app's commands from what a plugin lists and runs", () => {
    const onOpenSettings = vi.fn();
    remove = registerAppCommands(() => handlers({ onOpenSettings }));
    expect(appCommands().length).toBe(COMMANDS.length);
    expect(commands().some((command) => command.app)).toBe(false);
    expect(runCommand("settings")).toBe(false);
    expect(onOpenSettings).not.toHaveBeenCalled();
    // A plugin's command may share a name with one of the app's.
    const run = vi.fn();
    const off = registerCommand({ id: "settings", title: () => "Mine", run });
    expect(runCommand("settings")).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(onOpenSettings).not.toHaveBeenCalled();
    off();
  });
});
