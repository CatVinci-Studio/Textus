//! A text file's bytes as text, and back in the same encoding: UTF-8 (with
//! or without a BOM), UTF-16 with a BOM, and GBK / GB18030, the Chinese
//! files Windows Notepad and older editors write. The one decoder every
//! reader of a document uses, so a file that opens also searches, indexes
//! and reaches the AI.

use encoding_rs::{Encoding, GB18030, UTF_16BE, UTF_16LE};

/// How a document's bytes are text. Shape shared with `TextEncoding` in
/// `src/platform/bindings/files.ts`. A BOM is kept in the text as its
/// first character (U+FEFF), so it is written back as it was read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "lowercase")]
pub enum TextEncoding {
    #[default]
    Utf8,
    Utf16le,
    Utf16be,
    /// Read from a GBK or GB18030 file; written as GB18030, a superset of
    /// GBK in which every character fits.
    Gb18030,
}

impl TextEncoding {
    const ALL: [(Self, &'static str); 4] = [
        (Self::Utf8, "utf8"),
        (Self::Utf16le, "utf16le"),
        (Self::Utf16be, "utf16be"),
        (Self::Gb18030, "gb18030"),
    ];

    /// Its name as serialized: where it travels inside a string.
    pub fn name(self) -> &'static str {
        Self::ALL
            .iter()
            .find(|(e, _)| *e == self)
            .map_or("utf8", |(_, n)| n)
    }

    /// The encoding `name` names, if any.
    pub fn named(name: &str) -> Option<Self> {
        Self::ALL.iter().find(|(_, n)| *n == name).map(|(e, _)| *e)
    }
}

/// Formats that are never text though their start reads as ASCII: never
/// taken for a legacy encoding.
const BINARY_STARTS: [&[u8]; 2] = [b"%PDF-", b"PK\x03\x04"];

/// `bytes` as text and its encoding: a BOM's, else UTF-8, else GB18030
/// when every byte reads as such; None for anything else (binary). Never
/// lossy: a byte that doesn't decode is no text of ours.
pub fn decode(bytes: &[u8]) -> Option<(String, TextEncoding)> {
    let with_bom = |encoding: &'static Encoding, kind| {
        let (text, malformed) = encoding.decode_without_bom_handling(&bytes[2..]);
        (!malformed).then(|| (format!("\u{FEFF}{text}"), kind))
    };
    match bytes {
        [0xFF, 0xFE, ..] => return with_bom(UTF_16LE, TextEncoding::Utf16le),
        [0xFE, 0xFF, ..] => return with_bom(UTF_16BE, TextEncoding::Utf16be),
        _ => {}
    }
    // A UTF-8 BOM is valid UTF-8: it stays in the text as U+FEFF.
    if let Ok(text) = std::str::from_utf8(bytes) {
        return Some((text.to_string(), TextEncoding::Utf8));
    }
    if bytes.contains(&0) || BINARY_STARTS.iter().any(|s| bytes.starts_with(s)) {
        return None;
    }
    // Only where the text writes back as the same bytes: a few sequences
    // (0x80, A3 A0) don't, and a save would alter what was never edited.
    GB18030
        .decode_without_bom_handling_and_without_replacement(bytes)
        .filter(|text| *encode(text, TextEncoding::Gb18030) == *bytes)
        .map(|text| (text.into_owned(), TextEncoding::Gb18030))
}

/// A far file's bytes as text (a phone's pick, read by its plugin), with
/// its encoding. Shape shared with `DecodedText` in
/// `src/platform/bindings/files.ts`.
#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct DecodedText {
    pub text: String,
    pub encoding: TextEncoding,
}

/// `base64`'s bytes decoded as a document's: one decoder for every
/// platform, whatever its webview.
pub fn decode_base64(base64: &str) -> Result<DecodedText, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD.decode(base64).map_err(|e| e.to_string())?;
    decode_or_error(&bytes)
        .map(|(text, encoding)| DecodedText { text, encoding })
        .map_err(|e| e.to_string())
}

/// `decode` as a read's error: the one a UTF-8 read gave before.
pub fn decode_or_error(bytes: &[u8]) -> std::io::Result<(String, TextEncoding)> {
    decode(bytes).ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "stream did not contain valid UTF-8",
        )
    })
}

/// The text of the file at `path`, whatever its encoding.
pub fn read_text(path: &std::path::Path) -> std::io::Result<String> {
    decode_or_error(&std::fs::read(path)?).map(|(text, _)| text)
}

/// `text` in `encoding`'s bytes. A leading U+FEFF becomes that
/// encoding's BOM; UTF-16 always has one, the only way it is read.
pub fn encode(text: &str, encoding: TextEncoding) -> Vec<u8> {
    let bom = if text.starts_with('\u{FEFF}') {
        ""
    } else {
        "\u{FEFF}"
    };
    let utf16 = || bom.encode_utf16().chain(text.encode_utf16());
    match encoding {
        TextEncoding::Utf8 => text.as_bytes().to_vec(),
        TextEncoding::Utf16le => utf16().flat_map(u16::to_le_bytes).collect(),
        TextEncoding::Utf16be => utf16().flat_map(u16::to_be_bytes).collect(),
        // GB18030 maps every Unicode scalar: never a replacement.
        TextEncoding::Gb18030 => GB18030.encode(text).0.into_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "# 潮汐\n\n月亮每天两次牵引海水。 Tides 🌊\n";

    #[test]
    fn each_encoding_reads_and_writes_back_the_same_bytes() {
        for (encoding, bom) in [
            (TextEncoding::Utf8, false),
            (TextEncoding::Utf8, true),
            (TextEncoding::Utf16le, true),
            (TextEncoding::Utf16be, true),
            (TextEncoding::Gb18030, false),
        ] {
            let text = if bom {
                format!("\u{FEFF}{TEXT}")
            } else {
                TEXT.to_string()
            };
            let bytes = encode(&text, encoding);
            assert_eq!(
                decode(&bytes),
                Some((text.clone(), encoding)),
                "{encoding:?}"
            );
            assert_eq!(encode(&decode(&bytes).unwrap().0, encoding), bytes);
        }
    }

    #[test]
    fn a_gbk_file_reads_as_gb18030() {
        let (gbk, _, _) = encoding_rs::GBK.encode("中文笔记：第一章");
        assert_eq!(
            decode(&gbk),
            Some(("中文笔记：第一章".to_string(), TextEncoding::Gb18030))
        );
        // Saved untouched, the same bytes.
        let (text, encoding) = decode(&gbk).unwrap();
        assert_eq!(encode(&text, encoding), gbk.as_ref());
    }

    #[test]
    fn utf16_bom_bytes_are_written_back() {
        assert_eq!(
            encode("\u{FEFF}a", TextEncoding::Utf16le),
            [0xFF, 0xFE, b'a', 0]
        );
        assert_eq!(
            encode("\u{FEFF}a", TextEncoding::Utf16be),
            [0xFE, 0xFF, 0, b'a']
        );
        // Text that lost its BOM (an AI's whole new text) still gets one.
        assert_eq!(encode("a", TextEncoding::Utf16le), [0xFF, 0xFE, b'a', 0]);
    }

    #[test]
    fn binary_is_never_text() {
        // A NUL, a PDF's and a zip's start, a byte GB18030 has no reading of.
        assert_eq!(decode(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\xff"), None);
        assert_eq!(decode(b"%PDF-1.7\n\xe2\xe3\xcf\xd3\n"), None);
        assert_eq!(decode(b"PK\x03\x04\x14\x80"), None);
        assert_eq!(decode(b"abc\xff"), None);
        // Bytes GB18030 reads but writes back otherwise: refused, never
        // altered by a save.
        assert_eq!(decode(b"price \x80 5"), None);
        assert_eq!(decode(b"\xa3\xa0"), None);
        // An odd UTF-16 tail doesn't decode either.
        assert_eq!(decode(&[0xFF, 0xFE, b'a']), None);
    }
}
