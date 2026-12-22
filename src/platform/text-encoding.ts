import type { TextEncoding } from "./bindings/files";

/**
 * A text file's bytes as text on the browser's stand-in disk (the dev
 * shim, e2e), where there is no backend: the order and refusals of
 * `decode` in src-tauri/crates/files/src/text_encoding.rs, its check that
 * GB18030 or GBK text writes back as the same bytes approximated (the
 * browser has no encoder for either). The app's far folders decode in the backend
 * (`decode_document`). A BOM stays in the text as U+FEFF, as there.
 */

/** Formats never taken for a legacy encoding though their start is ASCII. */
const BINARY_STARTS = [
  [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  [0x50, 0x4b, 0x03, 0x04], // PK\3\4
];

const startsWith = (bytes: Uint8Array, start: readonly number[]) =>
  start.every((b, i) => bytes[i] === b);

/** `bytes` decoded strictly as `label`, or null where one doesn't read. */
function strict(label: string, bytes: Uint8Array): string | null {
  try {
    return new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return null;
  }
}

/** `bytes` as text and its encoding; null for anything not text. */
export function decodeText(
  bytes: Uint8Array,
): { text: string; encoding: TextEncoding } | null {
  const bom: TextEncoding | null =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf16be"
        : null;
  if (bom) {
    const text = strict(bom === "utf16le" ? "utf-16le" : "utf-16be", bytes);
    return text === null ? null : { text, encoding: bom };
  }
  const utf8 = strict("utf-8", bytes);
  if (utf8 !== null) return { text: utf8, encoding: "utf8" };
  if (bytes.includes(0) || BINARY_STARTS.some((s) => startsWith(bytes, s)))
    return null;
  // The browser's "gbk" decoder is its GB18030 one, and it has no encoder
  // to check a round trip: the cases the backend's check tells apart are
  // told by hand. A3 A0 writes back as neither (read as U+E5E5, or as an
  // ideographic space, which is A1 A1); a euro sign that isn't GB18030's
  // A2 E3 is Windows' single byte 0x80 (GBK).
  const gb = strict("gb18030", bytes);
  if (
    gb === null ||
    gb.includes("\uE5E5") ||
    count(gb, "\u3000") !== pairs(bytes, 0xa1, 0xa1)
  )
    return null;
  const gbk = count(gb, "€") !== pairs(bytes, 0xa2, 0xe3);
  return { text: gb, encoding: gbk ? "gbk" : "gb18030" };
}

const count = (text: string, char: string) => text.split(char).length - 1;

/** How many times `bytes` hold `a` followed by `b`. */
const pairs = (bytes: Uint8Array, a: number, b: number) =>
  bytes.filter((x, i) => x === a && bytes[i + 1] === b).length;

/** Base64's bytes. */
export function base64Bytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}
