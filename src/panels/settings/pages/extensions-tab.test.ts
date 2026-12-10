import { describe, expect, it } from "vitest";
import { extensionsStartTab, extensionsTabs } from "./extensions-tab";

describe("extensionsTabs", () => {
  it("has the plugins and, with Textus AI, Create: themes, skills and MCP have pages of their own", () => {
    expect(extensionsTabs({ ai: true })).toEqual(["plugins", "create"]);
  });

  it("has Plugins alone where there is no Textus AI - iOS", () => {
    expect(extensionsTabs({ ai: false })).toEqual(["plugins"]);
  });
});

describe("extensionsStartTab", () => {
  it("opens on Plugins", () => {
    expect(extensionsStartTab()).toBe("plugins");
  });
});
