import { describe, expect, it, vi } from "vitest";
import type { DocTab } from "../../editor/document/doc-tabs";

vi.mock("../../platform/ipc", async () => ({
  fs: (await import("../../platform/dev/stand-in-ipc")).standInLinks(),
}));

const { documentToLinkFrom, fileLinkSource, linkBetween } =
  await import("./link-to-file");

const linkTo = (path: string, wiki: boolean) =>
  fileLinkSource(
    linkBetween("/v", path, "/v/notes/Today.md"),
    path,
    "/v/notes/Today.md",
    { wiki, format: wiki ? "shortest" : "relative" },
  );

describe("a link to a file from the tree", () => {
  it("is a picture for an image, in either link style", async () => {
    expect(await linkTo("/v/assets/a b.png", false)).toBe(
      "![](../assets/a%20b.png)",
    );
    expect(await linkTo("/v/assets/a b.png", true)).toBe("![[a b.png]]");
  });

  it("keeps a picture whose name has brackets whole", async () => {
    const shot = "/v/shot [1].png";
    const link = await fileLinkSource(
      linkBetween("/v", shot, "/v/notes/Today.md"),
      shot,
      "/v/notes/Today.md",
      { wiki: false, format: "relative" },
    );
    expect(link.startsWith("![](")).toBe(true);
    expect(link).toContain("shot");
    expect(link.endsWith(")")).toBe(true);
  });

  it("is a link for anything else, a file's named with its extension", async () => {
    expect(await linkTo("/v/notes/Today.md", false)).toBe("[Today](Today.md)");
    const pdf = "/v/report.pdf";
    const linkToPdf = (wiki: boolean) =>
      fileLinkSource(
        linkBetween("/v", pdf, "/v/notes/Today.md"),
        pdf,
        "/v/notes/Today.md",
        { wiki, format: wiki ? "shortest" : "relative" },
      );
    expect(await linkToPdf(false)).toBe("[report.pdf](../report.pdf)");
    expect(await linkToPdf(true)).toBe("[[report.pdf]]");
  });

  it("goes only into a saved note open to writing", async () => {
    const tab = (over: Partial<DocTab>) =>
      [{ id: "t", path: "/v/a.md", ...over }] as DocTab[];
    expect(documentToLinkFrom(tab({}), "t")).toBe("/v/a.md");
    expect(documentToLinkFrom(tab({}), "other")).toBeNull();
    expect(documentToLinkFrom(tab({ path: null }), "t")).toBeNull();
    expect(documentToLinkFrom(tab({ readOnly: true }), "t")).toBeNull();
    expect(documentToLinkFrom(tab({ path: "/v/r.pdf" }), "t")).toBeNull();
  });
});
