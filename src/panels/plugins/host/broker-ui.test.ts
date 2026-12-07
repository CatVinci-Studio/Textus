import { describe, expect, it, vi } from "vitest";
import { stopPluginUi, uiHandlers } from "./broker-ui";
import { pluginWhenKeys } from "../contributions/plugin-when-keys";
import { evaluateWhen } from "../contributions/when";
import type { PluginScope } from "./broker-scope";
import { lateContextItems } from "../../../shell/registry/context-menu-items";
import { standIn } from "../../../platform/utils/stand-in";
import type { CallOptions } from "./rpc";

function scopeOf(id: string, granted: string[]) {
  const runCommand = vi.fn(() => Promise.resolve(null));
  const scope = standIn<PluginScope>({
    id,
    name: () => id,
    need: (permission: string) => {
      if (!granted.includes(permission))
        throw new Error(`${id} was not granted ${permission}.`);
    },
    deps: { runCommand },
  });
  const handlers = uiHandlers(scope);
  return {
    execute: handlers["commands.execute"],
    setContext: handlers["commands.setContext"],
    runCommand,
  };
}

describe("commands.setContext", () => {
  it("sets the plugin's own when keys, and they go when it stops", () => {
    const { setContext } = scopeOf("a.notes", []);
    setContext({ key: "a.notes.focus", value: true });
    setContext({ key: "a.notes.mode", value: "review" });
    expect(pluginWhenKeys()).toEqual({
      "a.notes.focus": true,
      "a.notes.mode": "review",
    });
    expect(
      evaluateWhen("a.notes.focus && a.notes.mode == review", pluginWhenKeys()),
    ).toBe(true);
    setContext({ key: "a.notes.focus", value: false });
    expect(pluginWhenKeys()).toEqual({ "a.notes.mode": "review" });
    stopPluginUi("a.notes");
    expect(pluginWhenKeys()).toEqual({});
  });

  it("refuses another's keys and Textus's", () => {
    const { setContext } = scopeOf("a.notes", []);
    expect(() => setContext({ key: "b.sync.on", value: true })).toThrow();
    expect(() => setContext({ key: "isMac", value: true })).toThrow();
    expect(() => setContext({ key: "a.notes.x", value: 3 })).toThrow();
  });
});

describe("commands.execute", () => {
  it("runs Textus's commands and the plugin's own", async () => {
    const { execute, runCommand } = scopeOf("a.notes", []);
    await execute({ command: "textus.save", args: [] });
    await execute({ command: "a.notes.add", args: [] });
    expect(runCommand).toHaveBeenCalledTimes(2);
  });

  it("runs another plugin's command only with leave to", async () => {
    const without = scopeOf("a.notes", []);
    expect(() => without.execute({ command: "b.sync.push", args: [] })).toThrow(
      /commands:b\.sync/,
    );
    expect(without.runCommand).not.toHaveBeenCalled();
    const granted = scopeOf("a.notes", ["commands:b.sync"]);
    await granted.execute({ command: "b.sync.push", args: [1] });
    expect(granted.runCommand).toHaveBeenCalledWith(
      "b.sync.push",
      [1],
      "a.notes",
    );
  });
});

describe("ui.pick as a command line", () => {
  it("counts its Enter as a key pressed, for the editor ops that follow", async () => {
    const { held } = await import("../contributions/key-holder");
    held.owner = {
      plugin: "catvinci.vim",
      name: "Vim",
      capture: { mode: "some", keys: [] },
      deliver: () => {},
      lastKeyAt: 0,
    };
    const scope = standIn<PluginScope>({
      id: "catvinci.vim",
      name: () => "Vim",
      need: () => {},
      deps: { pickWithCommands: () => Promise.resolve("12") },
    });
    await uiHandlers(scope)["ui.pick"]({ items: [], commands: true });
    expect(Date.now() - held.owner.lastKeyAt).toBeLessThan(1000);
    held.owner = null;
  });
});

describe("ui.registerContextMenu", () => {
  it("adds what a plugin answers in time, runs its command, and goes when it stops", async () => {
    vi.useFakeTimers();
    const runCommand = vi.fn(() => Promise.resolve(null));
    const scope = standIn<PluginScope>({
      id: "a.cite",
      name: () => "Cite",
      deps: { runCommand },
      request: async () => [
        {
          label: "Cite @smith2020",
          command: "a.cite.open",
          args: ["smith2020"],
        },
        { label: "", command: "a.cite.none" },
        { label: "No command" },
      ],
    });
    uiHandlers(scope)["ui.registerContextMenu"]({ where: "editor" });
    let slowSignal: AbortSignal | undefined;
    const slow = standIn<PluginScope>({
      ...scope,
      id: "a.slow",
      request: (_method: string, _params: unknown, options?: CallOptions) => {
        slowSignal = options?.signal;
        return new Promise(() => {});
      },
    });
    uiHandlers(slow)["ui.registerContextMenu"]({ where: "editor" });
    const found = lateContextItems("editor/context", {
      path: null,
      selectedText: "smith",
    });
    await vi.advanceTimersByTimeAsync(600);
    const items = (await found) ?? [];
    expect(items.map((i) => i.label)).toEqual(["Cite @smith2020"]);
    // The late one is called off in its plugin, not left working.
    expect(slowSignal?.aborted).toBe(true);
    items[0].onSelect();
    expect(runCommand).toHaveBeenCalledWith(
      "a.cite.open",
      ["smith2020"],
      "a.cite",
    );
    stopPluginUi("a.cite");
    stopPluginUi("a.slow");
    expect(lateContextItems("editor/context", { path: null })).toBeNull();
    vi.useRealTimers();
  });
});
