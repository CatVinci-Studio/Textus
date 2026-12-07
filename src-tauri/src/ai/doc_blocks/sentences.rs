//! A block's units: what an edit names below the block. A paragraph's units
//! are its sentences (Unicode's sentence boundaries, UAX #29); any other
//! block - a heading, a list, a table, code, a picture - is one unit. The
//! units of a block, joined, are the block again, so the model can be shown
//! an id before each and an edit by ids is exact. The frontend is handed
//! the units of every edit the backend resolves (`units`, and a change's
//! `parts`); only whole new text, compared once finished, is still cut in
//! the frontend (src/panels/ai/revision/sentence-pairs.ts).

use regex::Regex;
use std::sync::LazyLock;
use unicode_segmentation::UnicodeSegmentation;

/// Inline Markdown a sentence boundary can't fall inside: code spans, maths,
/// a link's or picture's destination, an autolink, a bare address. The
/// segmenter reads prose; these are not.
static INLINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"`+[^`]*`+|\$[^$\n]+\$|\]\([^)\n]*\)|<[a-zA-Z][^>\n]*>|https?://[^\s)\]>]+")
        .unwrap()
});

/// Where a block's units are in its markdown, in bytes; one span for a
/// block that isn't prose.
pub(crate) fn unit_spans(markdown: &str, kind: &str) -> Vec<(usize, usize)> {
    if kind != "paragraph" || markdown.is_empty() {
        return vec![(0, markdown.len())];
    }
    let inline: Vec<(usize, usize)> = INLINE
        .find_iter(markdown)
        .map(|m| (m.start(), m.end()))
        .collect();
    let inside = |at: usize| inline.iter().any(|&(s, e)| s < at && at < e);
    let mut spans: Vec<(usize, usize)> = Vec::new();
    for (start, sentence) in markdown.split_sentence_bound_indices() {
        let end = start + sentence.len();
        // Whitespace alone (a line break the segmenter cut after) belongs to
        // the sentence before it, as does a cut inside inline Markdown.
        match spans.last_mut() {
            Some(last) if sentence.trim().is_empty() || inside(start) => last.1 = end,
            _ => spans.push((start, end)),
        }
    }
    if spans.is_empty() {
        spans.push((0, markdown.len()));
    }
    spans
}

/// An id as the model writes it, as a block's id and the unit it names
/// (1-based): `k3f9` is the whole block, `k3f9.2` its second sentence.
pub(crate) fn parse_unit_id(id: &str) -> (&str, Option<usize>) {
    let id = super::clean_id(id);
    match id.rsplit_once('.') {
        Some((block, n)) => match n.parse::<usize>() {
            Ok(n) if n > 0 => (block, Some(n)),
            _ => (id, None),
        },
        None => (id, None),
    }
}

/// The id of a block's `n`th unit (1-based) as the document shows it.
pub(crate) fn unit_id(block: &str, n: usize) -> String {
    format!("{block}.{n}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units<'a>(markdown: &'a str, kind: &str) -> Vec<&'a str> {
        unit_spans(markdown, kind)
            .into_iter()
            .map(|(s, e)| &markdown[s..e])
            .collect()
    }

    #[test]
    fn a_paragraph_is_its_sentences_joined() {
        let p = "One thing. Another, e.g. this one! A third?";
        let u = units(p, "paragraph");
        assert_eq!(u.concat(), p);
        assert_eq!(u, ["One thing. ", "Another, e.g. this one! ", "A third?"]);
    }

    #[test]
    fn cjk_sentences_end_at_their_stops_with_closing_quotes() {
        let p = "她说：“走吧。”他没动。窗外下着雨……";
        let u = units(p, "paragraph");
        assert_eq!(u.concat(), p);
        assert_eq!(u, ["她说：“走吧。”", "他没动。", "窗外下着雨……"]);
    }

    #[test]
    fn markdown_inline_marks_do_not_cut_a_sentence() {
        let p = "See [the site](https://example.com/a.b?c=1) and `x.y()` now. Then $3.14$ more.";
        let u = units(p, "paragraph");
        assert_eq!(
            u,
            [
                "See [the site](https://example.com/a.b?c=1) and `x.y()` now. ",
                "Then $3.14$ more."
            ]
        );
    }

    #[test]
    fn other_blocks_are_one_unit() {
        for kind in ["heading", "list", "table", "code", "picture", "quote"] {
            assert_eq!(units("- One. Two.\n- Three.", kind).len(), 1, "{kind}");
        }
    }

    #[test]
    fn a_soft_line_break_stays_with_its_sentence() {
        let u = units("Roses are red.\nViolets are blue.", "paragraph");
        assert_eq!(u, ["Roses are red.\n", "Violets are blue."]);
    }

    #[test]
    fn ids_name_a_block_or_one_of_its_units() {
        assert_eq!(parse_unit_id("k3f9"), ("k3f9", None));
        assert_eq!(parse_unit_id("[#k3f9.2]"), ("k3f9", Some(2)));
        assert_eq!(parse_unit_id("k3f9-2.10"), ("k3f9-2", Some(10)));
        assert_eq!(parse_unit_id("k3f9.0"), ("k3f9.0", None));
        assert_eq!(unit_id("k3f9", 3), "k3f9.3");
    }
}
