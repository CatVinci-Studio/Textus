import { useEffect } from "react";
import { COMMANDS, commandLabel } from "../../platform/commands/command-table";
import { useLatest } from "../../platform/utils/hooks/useLatest";
import { registerCommand } from "../../ui/registry/commands";
import {
  canRunHere,
  leftOutOfMenu,
} from "../../ui/registry/menu/command-state";
import { RUNNERS, runnerOf, type CommandHandlers } from "./runners";

/**
 * Puts the app's own commands in the registry (ui/registry/commands.ts):
 * each of the command table's with its runner, then each family's
 * ("recent:<path>"). `h` is read as a command runs. The returned function
 * takes them out again.
 */
export function registerAppCommands(h: () => CommandHandlers): () => void {
  const own = COMMANDS.map((command) => {
    const [run, rest] = runnerOf(command.id)!;
    const hidden = command.palette === false || leftOutOfMenu(command.id);
    return registerCommand({
      id: command.id,
      app: true,
      title: (t) => commandLabel(t, command),
      run: () => run(h(), rest),
      enabled: () => canRunHere(command.id),
      ...(hidden ? { palette: false } : {}),
    });
  });
  const families = Object.keys(RUNNERS)
    .filter((name) => name.endsWith(":"))
    .map((name) =>
      registerCommand({
        id: name,
        app: true,
        family: true,
        title: () => name,
        run: (rest) => RUNNERS[name](h(), String(rest)),
      }),
    );
  return () => [...own, ...families].forEach((remove) => remove());
}

/** The window's commands, registered while it is up. */
export function useAppCommands(handlers: CommandHandlers): void {
  const latest = useLatest(handlers);
  useEffect(() => registerAppCommands(() => latest.current), [latest]);
}
