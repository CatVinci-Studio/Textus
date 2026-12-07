import { describe, expect, it, vi } from "vitest";

vi.mock("../../platform/ipc", async () => ({
  fs: (await import("../../platform/dev/stand-in-ipc")).standInLinks(),
}));

const { noteItems } = await import("./note-completion");

const files = ["/v/Inbox.md", "/v/a/Idea.md", "/v/b/Idea.md"].map((path) => ({
  path,
  rel: path.slice(3),
}));
const inserts = async (
  format: "shortest" | "relative" | "absolute",
  wiki = true,
) =>
  (
    await noteItems(files as never, "/v", "/v/a/Today.md", { wiki, format })
  ).map((i) => i.insert);

describe("[[ lists the folder's notes", () => {
  it("as wiki links by the shortest name that finds each", async () => {
    expect(await inserts("shortest")).toEqual([
      "[[Inbox]]",
      "[[a/Idea|Idea]]",
      "[[b/Idea|Idea]]",
    ]);
  });

  it("in a vault's relative or absolute format", async () => {
    expect(await inserts("relative")).toEqual([
      "[[../Inbox|Inbox]]",
      "[[Idea]]",
      "[[../b/Idea|Idea]]",
    ]);
    expect(await inserts("absolute")).toEqual([
      "[[Inbox]]",
      "[[a/Idea|Idea]]",
      "[[b/Idea|Idea]]",
    ]);
  });

  it("as standard links by their path where nothing says otherwise", async () => {
    expect(await inserts("relative", false)).toEqual([
      "[Inbox](../Inbox.md)",
      "[Idea](Idea.md)",
      "[Idea](../b/Idea.md)",
    ]);
  });
});
