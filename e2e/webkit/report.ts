import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

// What a runner scenario measured: a JSON line on stdout and in
// test-results/webkit/<name>.jsonl.

const OUT = resolve(import.meta.dirname, "../../test-results/webkit");

/** Records a measurement (no pass or fail). */
export function record(name: string, data: object) {
  const line = JSON.stringify({ name, at: new Date().toISOString(), ...data });
  console.log(line);
  mkdirSync(OUT, { recursive: true });
  appendFileSync(resolve(OUT, `${slug(name)}.jsonl`), `${line}\n`);
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
