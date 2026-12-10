import { describe, expect, it } from "vitest";
import { settingsFileText, settingsFromFile } from "./settings-file";
import { DEFAULT_SETTINGS } from "./settings-table";
import type { Settings } from "./settings-types";

const server = {
  id: "gh",
  name: "GitHub",
  enabled: true,
  command: "npx",
  args: ["github-mcp"],
  env: { GITHUB_TOKEN: "secret-token" },
  url: "",
  headers: {},
};

const mine: Settings = {
  ...DEFAULT_SETTINGS,
  language: "en",
  agentWorkspaceRoot: "/Users/me/Notes",
  mcpServers: [server],
};

describe("the settings file", () => {
  it("leaves MCP tokens out", () => {
    const text = settingsFileText(mine, {});
    expect(text).not.toContain("secret-token");
    expect(JSON.parse(text).settings.mcpServers[0].env).toEqual({
      GITHUB_TOKEN: "",
    });
  });

  it("comes back as it went, this computer's tokens and folders kept", () => {
    const other: Settings = {
      ...mine,
      language: "de",
      agentWorkspaceRoot: "/home/other/Notes",
    };
    const imported = settingsFromFile(
      settingsFileText(other, {}),
      mine,
    )?.settings;
    expect(imported?.language).toBe("de");
    expect(imported?.agentWorkspaceRoot).toBe("/Users/me/Notes");
    expect(imported?.mcpServers[0].env).toEqual({
      GITHUB_TOKEN: "secret-token",
    });
  });

  it("leaves this computer's own settings out of the file", () => {
    const text = settingsFileText(
      {
        ...mine,
        proxyHost: "10.0.0.2",
        proxyUsername: "alice",
        proxyPassword: "open sesame",
        zoom: 1.2,
      },
      {},
    );
    const written = JSON.parse(text).settings;
    expect(written).not.toHaveProperty("agentWorkspaceRoot");
    expect(written).not.toHaveProperty("proxyHost");
    expect(written).not.toHaveProperty("proxyUsername");
    expect(written).not.toHaveProperty("proxyPassword");
    expect(written).not.toHaveProperty("zoom");
    expect(written.language).toBe("en");
  });

  it("brings imported themes with their CSS, and keeps this computer's", () => {
    // Marked dark, but its dark CSS couldn't be read.
    const paper = { id: "paper", name: "Paper", hasDark: true };
    const local = { id: "local", name: "Local", hasDark: false };
    const lost = { id: "lost", name: "Lost", hasDark: false };
    const other: Settings = {
      ...mine,
      userThemes: [paper, lost],
      themeId: "lost",
    };
    const text = settingsFileText(other, { paper: { light: "body{}" } });
    const imported = settingsFromFile(text, {
      ...mine,
      userThemes: [local],
      themeId: "local",
    });
    expect(imported?.themes).toEqual({ paper: { light: "body{}" } });
    expect(imported?.settings.userThemes).toEqual([
      local,
      { ...paper, hasDark: false },
    ]);
    // Its CSS didn't come along, so the theme in use stays.
    expect(imported?.settings.themeId).toBe("local");
  });

  it("brings a built-in theme in use (Slate) along", () => {
    const text = settingsFileText({ ...mine, themeId: "slate" }, {});
    expect(settingsFromFile(text, mine)?.settings.themeId).toBe("slate");
  });

  it("carries AI records only when asked, and only well-formed ones", () => {
    const ai = {
      conversations: [{ id: "c1", updatedAt: 1, turns: [] }],
      memories: [{ path: "memory/likes.md", text: "tea" }],
    };
    expect(settingsFromFile(settingsFileText(mine, {}, ai), mine)?.ai).toEqual(
      ai,
    );
    expect(settingsFromFile(settingsFileText(mine, {}), mine)?.ai).toBeNull();
    const odd = JSON.parse(settingsFileText(mine, {}));
    odd.ai = { conversations: "all of them" };
    expect(settingsFromFile(JSON.stringify(odd), mine)?.ai).toBeNull();
  });

  it("is refused when it isn't Textus settings", () => {
    expect(settingsFromFile("{}", mine)).toBeNull();
    expect(settingsFromFile("not json", mine)).toBeNull();
    expect(settingsFromFile('{"language":"de"}', mine)).toBeNull();
  });
});
