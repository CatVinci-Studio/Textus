// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { commandOf } from "../platform/commands/command-table";
import { runnerOf } from "./commands/runners";
import { panels } from "./panels";

describe("the window's panels", () => {
  it("are each registered once", () => {
    const ids = panels().map((panel) => `${panel.place}:${panel.id}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "sidebar:tree",
      "sidebar:outline",
      "sidebar:search",
      "sidebar:plugins",
      "sidebar:settings",
      "tab:ai",
      "tab:settings",
      "tab:create",
      "tab:plugins",
    ]);
  });

  it("are called out by a command of the command table", () => {
    for (const panel of panels()) {
      if (!panel.command) continue;
      expect(commandOf(panel.command), panel.command).toBeDefined();
      expect(runnerOf(panel.command), panel.command).toBeDefined();
    }
    // Create is asked for from Settings and the AI; a plugin's page from
    // the Plugins panel's list.
    expect(
      panels()
        .filter((panel) => !panel.command)
        .map((panel) => panel.id),
    ).toEqual(["create", "plugins"]);
  });
});
