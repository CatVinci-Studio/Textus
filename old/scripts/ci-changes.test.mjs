import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bumpsVersion } from "./ci-changes.mjs";

const current = readFileSync("package.json", "utf8");
const version = JSON.parse(current).version;
const bumped = current.replace(`"version": "${version}"`, '"version": "9.9.9"');

describe("the full suite for a version bump", () => {
  it("finds a bump in package.json's version alone", () => {
    expect(bumpsVersion(current, bumped)).toBe(true);
    expect(bumpsVersion(current, current)).toBe(false);
    expect(bumpsVersion(null, current)).toBe(false);
  });
});
