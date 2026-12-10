import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import unanswered from "../../src/shell/dev/shim-unanswered.json";

// Guards: the browser stand-in answers every backend command, so a flow
// never fails for a command it cannot ask. No recorded mistake; a standing rule.
/** Every backend command, as the generated bindings name them. */
const bindings = join(__dirname, "../../src/platform/bindings");
const commands = new Set(
  readdirSync(bindings)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((name) =>
      [
        ...readFileSync(join(bindings, name), "utf8").matchAll(
          /^\s+([a-z][a-z0-9_]*): \(/gm,
        ),
      ].map((m) => m[1]),
    ),
);

/** The dev shim's sources, where the browser answers them. */
const shim = readdirSync(join(__dirname, "../../src/shell/dev"))
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) =>
    readFileSync(join(__dirname, "../../src/shell/dev", name), "utf8"),
  )
  .join("\n");

it("the dev shim answers every backend command, or lists it as answered by nothing in the browser", () => {
  const listed = new Set(unanswered);
  const missing = [...commands].filter(
    (name) => !shim.includes(`"${name}"`) && !listed.has(name),
  );
  // A new command is answered in the shim (as e2e flows need it), or put
  // in shim-unanswered.json, where the browser answers it with nothing.
  expect(missing).toEqual([]);
  // Answered now, or gone from the backend: off the list.
  const stale = unanswered.filter(
    (name) => !commands.has(name) || shim.includes(`"${name}"`),
  );
  expect(stale).toEqual([]);
});
