import { describe, expect, it } from "vitest";
import CASES from "./manifest-cases.json";
import PERMISSIONS from "./permissions.json";
import RULES from "./manifest-rules.json";
import { parseManifest } from "./manifest";

// Every rule between a manifest's fields is data the backend's check reads
// too (plugins/manifest.rs runs the same walk over the same files): a rule
// added there is kept on both sides, or both tests fail.

const manifest = (extra: object) => ({ ...CASES.base, ...extra });
const CONTRIBUTIONS: Record<string, object> = CASES.contributions;
const INCLUDES: Record<string, string[]> = PERMISSIONS.includes;

describe("the rules between a manifest's fields", () => {
  const desktopOnly = RULES.desktopOnly as ({ error: string } & (
    { field: string } | { permission: string }
  ))[];
  it.each(desktopOnly)("keeps %j on the desktop", (rule) => {
    const what =
      "field" in rule
        ? { [rule.field]: "x.js" }
        : { permissions: [rule.permission] };
    expect(() =>
      parseManifest(manifest({ ...what, platforms: ["desktop", "ios"] })),
    ).toThrow(rule.error);
    expect(parseManifest(manifest(what)).platforms).toEqual(["desktop"]);
  });

  it.each(RULES.contributionNeeds)("holds %j", (need) => {
    const example = CONTRIBUTIONS[need.contributes];
    expect(example, `an example of ${need.contributes}`).toBeDefined();
    const contributes = { [need.contributes]: [example] };
    const desktop = ["desktop"];
    expect(() =>
      parseManifest(manifest({ contributes, platforms: desktop })),
    ).toThrow(`contributes.${need.contributes} needs ${need.permission}.`);
    const covering = [
      need.permission,
      ...Object.keys(INCLUDES).filter((p) =>
        INCLUDES[p].includes(need.permission),
      ),
    ];
    for (const p of covering)
      expect(() =>
        parseManifest(
          manifest({ contributes, permissions: [p], platforms: desktop }),
        ),
      ).not.toThrow();
  });
});
