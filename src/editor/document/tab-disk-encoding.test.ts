import { expect, it, vi } from "vitest";

// A file read in another encoding than UTF-8 is written back in it; the
// tab converted, in UTF-8; a far folder's provider, which writes UTF-8
// only, leaves the tab saying so.

const disk = vi.hoisted(() => ({
  written: [] as unknown[][],
  wrote: "gb18030" as string | null,
}));
vi.mock("../../platform/ipc", () => ({
  fs: {
    readDocument: async () => ({
      text: "中文\r\n",
      version: "v1",
      encoding: "gb18030",
    }),
    writeDocument: async (...args: unknown[]) => {
      disk.written.push(args);
      return {
        kind: "saved",
        path: args[0],
        version: "v2",
        encoding: disk.wrote ?? args[3],
      };
    },
  },
  ownNotes: { read: async () => null },
}));

import {
  asUtf8,
  convertedToUtf8,
  notPlainUtf8,
  readDocument,
  writeDocument,
} from "./tab-disk";

it("keeps a GBK file's encoding on the tab and writes it back in it", async () => {
  disk.written.length = 0;
  const { content, disk: kept } = await readDocument("/a.md");
  expect(kept).toEqual({
    version: "v1",
    crlf: true,
    bom: false,
    encoding: "gb18030",
  });
  expect(notPlainUtf8(kept)).toBe(true);
  const saved = await writeDocument("/a.md", `${content}更多\n`, kept, "v1");
  expect(disk.written).toEqual([
    ["/a.md", "中文\r\n更多\r\n", "v1", "gb18030"],
  ]);
  expect(saved).toMatchObject({ disk: { encoding: "gb18030" } });
});

it("converted, a tab is unsaved and its next save writes plain UTF-8", async () => {
  disk.written.length = 0;
  disk.wrote = null;
  const { content, disk: kept } = await readDocument("/a.md");
  const tab = { content, disk: { ...kept, bom: true } };
  const converted = convertedToUtf8(tab)!;
  expect(converted.savedContent).not.toBe(content);
  expect(converted.disk).toMatchObject({ encoding: "utf8", bom: false });
  expect(notPlainUtf8(converted.disk)).toBe(false);
  expect(convertedToUtf8({ content, disk: converted.disk })).toBeNull();
  await writeDocument("/a.md", content, converted.disk, "v1");
  expect(disk.written).toEqual([["/a.md", "中文\r\n", "v1", "utf8"]]);
  // An empty document is unsaved too.
  expect(convertedToUtf8({ content: "", disk: kept })!.savedContent).not.toBe(
    "",
  );
});

it("Save As writes UTF-8, keeping only a UTF-8 file's own BOM", () => {
  const at = { version: "v1", crlf: true, bom: true };
  expect(asUtf8({ ...at, encoding: "utf16le" })).toEqual({
    ...at,
    bom: false,
    encoding: "utf8",
  });
  expect(asUtf8({ ...at, encoding: "utf8" })).toEqual({
    ...at,
    encoding: "utf8",
  });
});

it("a far folder's UTF-8-only write leaves the tab saying UTF-8", async () => {
  disk.wrote = "utf8";
  const { content, disk: kept } = await readDocument("/a.md");
  const saved = await writeDocument("/a.md", content, kept, "v1");
  expect(saved).toMatchObject({ disk: { encoding: "utf8" } });
  disk.wrote = "gb18030";
});
