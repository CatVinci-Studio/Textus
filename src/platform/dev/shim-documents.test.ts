import { expect, it } from "vitest";
import { documentCommand } from "./shim-documents";

it("a save over a canned file another app rewrote since it was read is a conflict, as on disk", async () => {
  const files = new Map<string, string>([["/w/a.md", "one"]]);
  const invoke = (cmd: string, args: unknown) => {
    const { path, contents } = args as { path: string; contents?: string };
    if (cmd === "read_text_file") return files.get(path) ?? null;
    if (cmd === "write_text_file") return void files.set(path, contents!);
    return null; // file_mtime_ms: no time told
  };
  const run = (cmd: string, args: Record<string, unknown>) =>
    documentCommand(cmd, args, invoke) as Promise<Record<string, unknown>>;
  const read = await run("read_document", { path: "/w/a.md" });
  const saved = await run("write_document", {
    path: "/w/a.md",
    text: "two",
    expected: read.version,
  });
  expect(saved.kind).toBe("saved");
  files.set("/w/a.md", "theirs");
  const again = await run("write_document", {
    path: "/w/a.md",
    text: "three",
    expected: saved.version,
  });
  expect(again.kind).toBe("changed");
  expect(files.get("/w/a.md")).toBe("theirs");
});
