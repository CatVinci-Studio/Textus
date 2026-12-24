import { describe, expect, it } from "vitest";
import { defaultShortcuts, storedShortcuts } from "./shortcut-defaults";

const defaults = defaultShortcuts(false);
const stored = (saved: unknown, commands?: Record<string, string>) =>
  storedShortcuts(saved, commands, defaults);

describe("shortcuts saved before an action had a key", () => {
  it("give it its default where the key is free", () => {
    expect(stored({ findReplace: "mod+f" })).toMatchObject({
      toggleReadOnly: "mod+shift+r",
      toggleAppearance: "mod+shift+d",
    });
  });

  it("keep the key on the action the user gave it", () => {
    const now = stored({ toggleZenMode: "mod+shift+r" });
    expect(now.toggleZenMode).toBe("mod+shift+r");
    expect(now.toggleReadOnly).toBe("");
    expect(now.toggleAppearance).toBe("mod+shift+d");
  });

  it("keep the key on the plugin's command the user gave it", () => {
    const now = stored({}, { "jane.stamp": "mod+shift+d", "jane.off": "" });
    expect(now.toggleAppearance).toBe("");
    expect(now.toggleReadOnly).toBe("mod+shift+r");
  });

  it("leave one the user cleared without a key", () => {
    expect(stored({ toggleReadOnly: "" }).toggleReadOnly).toBe("");
  });
});
