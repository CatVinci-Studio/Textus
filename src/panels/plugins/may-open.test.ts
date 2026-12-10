import { describe, expect, it, vi } from "vitest";

vi.mock("./views/webviews", () => ({
  webviewsOf: (id: string) =>
    id === "a.viewer" ? [{ resource: "/elsewhere/shown.pdf" }] : [],
}));

const { inOpenFolder, mayOpen } = await import("./may-open");
const RULES = (await import("./store/hidden-rules.json")).default;

describe("mayOpen", () => {
  it("opens the folder's files with files.read, never one elsewhere", () => {
    const read = ["files.read"];
    expect(mayOpen("a.b", read, "/notes", "/notes/x.md")).toBe(true);
    expect(mayOpen("a.b", read, "/notes", "/notes/../etc/passwd")).toBe(false);
    expect(mayOpen("a.b", read, "/notes", "/etc/passwd")).toBe(false);
    expect(mayOpen("a.b", [], "/notes", "/notes/x.md")).toBe(false);
    expect(mayOpen("a.b", read, null, "/notes/x.md")).toBe(false);
    // Nothing hidden there, but the folder's own .textus.
    expect(
      mayOpen("a.b", read, "/notes", "/notes/.obsidian/plugins/x/data.json"),
    ).toBe(false);
    expect(mayOpen("a.b", read, "/notes", "/notes/sub/.env")).toBe(false);
    expect(mayOpen("a.b", read, "/notes", "/notes/.textus/agent.md")).toBe(
      true,
    );
    // Writing includes reading.
    expect(mayOpen("a.b", ["files.write"], "/notes", "/notes/x.md")).toBe(true);
  });

  it("opens a file its own view shows, with no permission", () => {
    expect(mayOpen("a.viewer", [], null, "/elsewhere/shown.pdf")).toBe(true);
    expect(mayOpen("a.other", [], null, "/elsewhere/shown.pdf")).toBe(false);
  });
});

it("hands a plugin what the backend lets it read in the open folder, and nothing else", () => {
  const root = "/notes";
  for (const open of RULES.inFolderCases.open)
    expect(inOpenFolder(root, `${root}/${open}`), open).toBe(true);
  for (const shut of RULES.inFolderCases.shut)
    expect(inOpenFolder(root, `${root}/${shut}`), shut).toBe(false);
  expect(inOpenFolder(root, "/elsewhere/a.md")).toBe(false);
});
