import { describe, expect, it, vi } from "vitest";
import type { PluginDocumentMeta } from "../../../platform/ipc";

const links = vi.hoisted(() => ({ calls: { count: 0 } }));
vi.mock("../../../platform/ipc", async () => {
  const fs = (await import("../../../shell/dev/stand-in-ipc")).standInLinks();
  links.calls = fs.calls;
  return { fs, plugins: {} };
});

const { documentOf, targetLine } = await import("./metadata-cache");
const { linksAmong, resolveWritten } =
  await import("../../../editor/links/link-targets");

describe("a document's metadata", () => {
  const root = "/v";
  const meta = (rel: string, more: Partial<PluginDocumentMeta> = {}) => ({
    path: `${root}/${rel}`,
    rel,
    title: rel,
    frontmatter: null,
    headings: [],
    links: [],
    tags: [],
    tasks: [],
    blockIds: [],
    blocks: null,
    modifiedMs: null,
    ...more,
  });
  const docs = [
    meta("a/Note.md", {
      headings: [{ level: 2, text: "Plan", line: 3 }],
      blockIds: [{ id: "abc123", line: 7, text: "A line" }],
    }),
    meta("Note.md"),
    meta("b/x.md", {
      frontmatter: "tags: [one, '#two']\naliases: My note, Mine",
      tags: ["one", "three"],
      links: [{ target: "Note\\", text: "x", line: 0, wiki: true }],
    }),
  ];
  const among = linksAmong(
    root,
    docs.map((d) => d.path),
  );

  it("takes tags and aliases from front matter too, its links resolved by the backend", async () => {
    const x = await documentOf(docs[2], among);
    expect(x.tags).toEqual(["two", "one", "three"]);
    expect(x.aliases).toEqual(["My note", "Mine"]);
    expect(x.links[0].resolved).toBe("/v/Note.md");
  });

  it("asks where every document's links lead in one call", async () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      meta(`n/${i}.md`, {
        links: [
          { target: "Note", text: "n", line: 0, wiki: true },
          { target: "../Note.md", text: "m", line: 1, wiki: false },
        ],
      }),
    );
    const fresh = linksAmong(
      root,
      [...docs, ...many].map((d) => d.path),
    );
    const before = links.calls.count;
    await Promise.all(many.map((d) => documentOf(d, fresh)));
    expect(links.calls.count - before).toBe(1);
  });

  it("resolves a link as a click does, to the line of its block or heading", async () => {
    const documents = await Promise.all(docs.map((d) => documentOf(d, among)));
    const index = { byPath: new Map(documents.map((d) => [d.path, d])) };
    const block = (await resolveWritten(
      among,
      "[[Note#^abc123]]",
      "/v/a/y.md",
    ))!;
    expect(block).toMatchObject({ path: "/v/a/Note.md", block: "abc123" });
    expect(targetLine(index, block)).toBe(7);
    const heading = (await resolveWritten(
      among,
      "[[Note#Plan]]",
      "/v/a/y.md",
    ))!;
    expect(targetLine(index, heading)).toBe(3);
    // A heading named as a click names it: by its slug too.
    expect(targetLine(index, { ...heading, heading: "plan" })).toBe(3);
    expect(
      await resolveWritten(among, "[[Note v1.2]]", "/v/a/y.md"),
    ).toMatchObject({ path: "/v/a/Note v1.2.md", exists: false });
  });
});
