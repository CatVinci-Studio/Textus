import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKEND_COMMANDS } from "../../src/platform/volume";

/** The dev shim's sources, where the browser answers backend commands. */
const shim = readdirSync(join(__dirname, "../../src/shell/dev"))
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) =>
    readFileSync(join(__dirname, "../../src/shell/dev", name), "utf8"),
  )
  .join("\n");

describe("the volume's backend commands", () => {
  it("are each answered by the dev shim, which stands in for the backend in the browser", () => {
    const missing = BACKEND_COMMANDS.filter(
      (name) => !shim.includes(`"${name}"`),
    );
    expect(missing).toEqual([]);
  });
});
