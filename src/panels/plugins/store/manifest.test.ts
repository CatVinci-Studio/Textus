import { describe, expect, it } from "vitest";
import { pluginString } from "../host/plugin-string";
import { compareVersions } from "./versions";
import { localize, matchesFilename } from "./manifest";

// Reading a manifest is Rust's, with its tests
// (src-tauri/crates/plugins/src/manifest); these are what the window does with one.

describe("a manifest's strings", () => {
  const m = { l10n: { en: { hello: "Say hello" }, zh: { hello: "打个招呼" } } };
  it("are looked up by language, English after the base language", () => {
    // Traditional Chinese reads the English, not the Simplified.
    expect(localize(m, "%hello%", "zh-Hant")).toBe("Say hello");
    expect(localize(m, "%hello%", "fr")).toBe("Say hello");
    expect(localize(m, "Plain", "zh")).toBe("Plain");
    const zhOnly = { l10n: { zh: { hello: "打个招呼" } } };
    expect(localize(zhOnly, "%hello%", "fr")).toBe("打个招呼");
    expect(localize(zhOnly, "%missing%", "fr")).toBe("missing");
    // The frames get the lookup as source: it stands alone.
    const inFrame = new Function(
      `return ${pluginString.toString()}`,
    )() as typeof pluginString;
    expect(inFrame({ en: { n: "{0} of {1}" } }, "de", "n", [1, 2])).toBe(
      "1 of 2",
    );
  });
});

describe("versions", () => {
  it("order as semver, a pre-release before its release", () => {
    expect(compareVersions("1.3.0-beta.1", "1.3.0")).toBe(-1);
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.3.0", "1.3.0")).toBe(0);
    // Pre-release numbers count as numbers: rc.12 comes after rc.2.
    expect(compareVersions("1.3.13-rc.12", "1.3.13-rc.2")).toBe(1);
    expect(compareVersions("1.3.0-rc.1", "1.3.0-rc.beta")).toBe(-1);
    expect(compareVersions("1.3.0-rc", "1.3.0-rc.1")).toBe(-1);
  });
});

it("file name patterns match with * and without regard to case", () => {
  expect(matchesFilename("*.pdf", "Paper.PDF")).toBe(true);
  expect(matchesFilename("*.kanban.md", "todo.kanban.md")).toBe(true);
  expect(matchesFilename("*.kanban.md", "notes.md")).toBe(false);
  expect(matchesFilename("*.md", "a.md.bak")).toBe(false);
});
