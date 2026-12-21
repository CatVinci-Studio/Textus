import { expect, it } from "vitest";
import { base64Bytes, decodeText } from "./text-encoding";

// The same order and refusals as the backend's text_encoding.rs.

it("reads UTF-8, a BOM's UTF-16 and GBK, each with its encoding", () => {
  const utf8 = new TextEncoder().encode("\uFEFF# Café");
  expect(decodeText(utf8)).toEqual({ text: "\uFEFF# Café", encoding: "utf8" });
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toEqual({
    text: "\uFEFFa",
    encoding: "utf16le",
  });
  expect(decodeText(new Uint8Array([0xfe, 0xff, 0, 0x61]))).toEqual({
    text: "\uFEFFa",
    encoding: "utf16be",
  });
  // "# 第一章\n\n中文笔记。\n" as GBK.
  expect(decodeText(base64Bytes("IyC12tK71cIKCtbQzsSxyrzHoaMK"))).toEqual({
    text: "# 第一章\n\n中文笔记。\n",
    encoding: "gb18030",
  });
});

it("refuses what isn't text: a NUL, a PDF's or zip's start, a stray byte", () => {
  const bytes = (...b: number[]) => new Uint8Array(b);
  expect(decodeText(bytes(0x89, 0x50, 0x4e, 0x47, 0, 0xff))).toBeNull();
  expect(
    decodeText(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x0a, 0xe2, 0xe3)),
  ).toBeNull();
  expect(decodeText(bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x80))).toBeNull();
  expect(decodeText(bytes(0x61, 0x62, 0xff))).toBeNull();
  expect(decodeText(bytes(0xff, 0xfe, 0x61))).toBeNull();
});
