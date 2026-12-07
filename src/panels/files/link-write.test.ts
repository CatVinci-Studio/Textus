import { describe, expect, it, vi } from "vitest";

// The backend's resolver, as the browser stands in for it.
vi.mock("../../platform/ipc", async () => ({
  fs: (await import("../../platform/dev/stand-in-ipc")).standInLinks(),
}));

const { linkFiles, linkToTarget } = await import("./link-write");
type LinkStyle = import("./link-write").LinkStyle;
const { linksAmong, resolveWritten } = await import("./link-targets");

const ROOT = "/v";
const at = (rel: string) => `${ROOT}/${rel}`;
const all = [
  "Inbox.md",
  "a/Idea.md",
  "b/Idea.md",
  "a/My Note.md",
  "pic.png",
].map(at);
const among = linksAmong(ROOT, all);
const files = linkFiles(ROOT, all, among);
const wiki: LinkStyle = { wiki: true, format: "shortest" };
const link = (
  to: string,
  from: string,
  style: LinkStyle = wiki,
  options = {},
) => linkToTarget(files, at(to), at(from), style, options);

describe("links written as the folder wants them", () => {
  it("names a note by its name alone when no other file has it", async () => {
    expect(await link("a/My Note.md", "Inbox.md")).toBe("[[My Note]]");
    expect(await link("pic.png", "a/Idea.md")).toBe("[[pic.png]]");
  });

  it("names a note that shares its name by its path, shown by its name", async () => {
    expect(await link("b/Idea.md", "Inbox.md")).toBe("[[b/Idea|Idea]]");
  });

  it("adds a heading, a block, an alias and the embed mark", async () => {
    expect(
      await link("Inbox.md", "a/Idea.md", wiki, {
        heading: "Today",
        alias: "today",
      }),
    ).toBe("[[Inbox#Today|today]]");
    expect(
      await link("Inbox.md", "a/Idea.md", wiki, {
        block: "a1b2c3",
        embed: true,
      }),
    ).toBe("![[Inbox#^a1b2c3]]");
  });

  it("writes [[#Heading]] and [[#^id]] within the same note", async () => {
    expect(await link("Inbox.md", "Inbox.md", wiki, { heading: "H" })).toBe(
      "[[#H]]",
    );
    expect(await link("Inbox.md", "Inbox.md", wiki, { block: "x1" })).toBe(
      "[[#^x1]]",
    );
  });

  it("follows a vault's relative, absolute and Markdown formats", async () => {
    expect(
      await link("b/Idea.md", "a/Idea.md", { wiki: true, format: "relative" }),
    ).toBe("[[../b/Idea|Idea]]");
    expect(
      await link("a/My Note.md", "Inbox.md", {
        wiki: true,
        format: "absolute",
      }),
    ).toBe("[[a/My Note|My Note]]");
    expect(
      await link(
        "a/My Note.md",
        "Inbox.md",
        { wiki: false, format: "shortest" },
        { heading: "Part one" },
      ),
    ).toBe("[My Note](My%20Note.md#Part%20one)");
  });

  it("writes links that lead back to the note they name", async () => {
    for (const to of ["a/My Note.md", "b/Idea.md", "a/Idea.md"]) {
      const written = await link(to, "Inbox.md");
      expect((await resolveWritten(among, written, at("Inbox.md")))?.path).toBe(
        at(to),
      );
    }
  });
});
