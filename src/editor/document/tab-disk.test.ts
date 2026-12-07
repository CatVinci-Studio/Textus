import { describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({
  written: [] as [string, string, string | null][],
}));
vi.mock("../../platform/ipc", () => ({
  fs: {
    readDocument: async () => ({ text: "﻿one\r\ntwo\r\n", version: "v1" }),
    writeDocument: async (
      path: string,
      text: string,
      expected: string | null,
    ) => {
      disk.written.push([path, text, expected]);
      return { kind: "saved", path, version: "v2" };
    },
  },
  ownNotes: { read: async () => null },
}));

import { readDocument, writeDocument } from "./tab-disk";

describe("a tab's file", () => {
  it("is read as the editor's text, its line endings and BOM kept on the tab", async () => {
    expect(await readDocument("/a.md")).toEqual({
      content: "one\ntwo\n",
      disk: { version: "v1", crlf: true, bom: true },
    });
  });

  it("is written back in them over its version, and a new file plain", async () => {
    disk.written.length = 0;
    const { disk: kept } = await readDocument("/a.md");
    const saved = await writeDocument(
      "/a.md",
      "one\ntwo\nthree\n",
      kept,
      kept.version,
    );
    await writeDocument("/new.md", "one\n", null, null);
    expect(disk.written).toEqual([
      ["/a.md", "﻿one\r\ntwo\r\nthree\r\n", "v1"],
      ["/new.md", "one\n", null],
    ]);
    expect(saved).toEqual({
      kind: "saved",
      path: "/a.md",
      disk: { version: "v2", crlf: true, bom: true },
    });
  });
});
