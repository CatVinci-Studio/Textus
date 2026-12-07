//! JSON read as it arrives - a tool call's arguments streaming in - for
//! showing what a model is writing before it has finished. Each fragment is
//! read once, by a real (if forgiving) JSON reader that knows where it is:
//! a string is reported with the path of keys and indices that leads to it,
//! so a value that happens to spell a key, or a nested key of the same
//! name, is never taken for the field asked about.
//!
//! Only string values are reported; numbers and literals are read past.
//! Malformed JSON stops the reading (it is for display only; the finished
//! arguments are parsed whole by serde).

/// One step of a path: an object's key or an array's index.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Step {
    Key(String),
    Index(usize),
}

/// A step a caller looks for: a key, or any item of an array.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Pat<'a> {
    Key(&'a str),
    Item,
}

/// More of the string value at `path`, unescaped; `done` once its closing
/// quote has come.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Piece {
    pub path: Vec<Step>,
    pub text: String,
    pub done: bool,
}

impl Piece {
    /// Whether this piece's path is `pattern`.
    pub(crate) fn at(&self, pattern: &[Pat]) -> bool {
        self.path.len() == pattern.len()
            && self
                .path
                .iter()
                .zip(pattern)
                .all(|(step, pat)| match (step, pat) {
                    (Step::Key(k), Pat::Key(p)) => k == p,
                    (Step::Index(_), Pat::Item) => true,
                    _ => false,
                })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum At {
    /// A value starts here (the top, after `:`).
    Value,
    /// Just inside `[`: a value, or `]`.
    FirstItem,
    /// Just inside `{`: a key, or `}`.
    FirstKey,
    /// After `,` in an object: a key.
    Key,
    InKey,
    Colon,
    InString,
    /// A number, `true`, `false` or `null`, read past.
    Literal,
    /// After a value: `,` or the container's close.
    AfterValue,
    /// The top value is whole, or the JSON is broken: nothing more is read.
    Done,
}

#[derive(Clone, Copy, Debug)]
enum Frame {
    /// An object, and whether a key of it is on the path.
    Object {
        keyed: bool,
    },
    Array,
}

/// The reader. Feed it fragments in order with [`JsonStream::push`].
#[derive(Debug)]
pub(crate) struct JsonStream {
    at: At,
    frames: Vec<Frame>,
    path: Vec<Step>,
    /// The key or string value being read, as far as it has come.
    text: String,
    /// An escape cut off at a fragment's end: `\`, `\u00`, `\ud83d\u`...
    escape: String,
}

impl Default for JsonStream {
    fn default() -> Self {
        Self {
            at: At::Value,
            frames: Vec::new(),
            path: Vec::new(),
            text: String::new(),
            escape: String::new(),
        }
    }
}

/// What an escape so far stands for.
enum Escape {
    /// Cut off: more must come.
    More,
    /// Whole: the character it stands for (none for a broken one), and
    /// characters read past it that belong to what follows.
    Whole(Option<char>, String),
}

fn hex(s: &str) -> Option<u32> {
    (s.len() == 4 && s.chars().all(|c| c.is_ascii_hexdigit()))
        .then(|| u32::from_str_radix(s, 16).ok())
        .flatten()
}

/// `esc`, starting with `\`, read as far as it can be.
fn escape(esc: &str) -> Escape {
    let mut chars = esc.chars();
    chars.next();
    let Some(kind) = chars.next() else {
        return Escape::More;
    };
    let plain = match kind {
        'n' => '\n',
        't' => '\t',
        'r' => '\r',
        'b' => '\u{8}',
        'f' => '\u{c}',
        'u' => return unicode(&esc[2..]),
        // `\"`, `\\`, `\/`; anything else as written.
        other => other,
    };
    Escape::Whole(Some(plain), String::new())
}

/// After `\u`: four hex digits, and for the high half of a surrogate pair,
/// `\u` and the low half. What breaks the pattern is read as itself.
fn unicode(rest: &str) -> Escape {
    let bad = |s: &str, ok: &dyn Fn(usize, char) -> bool| {
        s.char_indices().find(|&(i, c)| !ok(i, c)).map(|(i, _)| i)
    };
    if let Some(at) = bad(rest, &|i, c| i >= 4 || c.is_ascii_hexdigit()) {
        return Escape::Whole(None, rest[at..].to_string());
    }
    if rest.len() < 4 {
        return Escape::More;
    }
    let code = hex(&rest[..4]).unwrap_or(0xFFFD);
    let after = &rest[4..];
    if !(0xD800..=0xDBFF).contains(&code) {
        return Escape::Whole(char::from_u32(code), after.to_string());
    }
    let low_shape = |i: usize, c: char| match i {
        0 => c == '\\',
        1 => c == 'u',
        2..=5 => c.is_ascii_hexdigit(),
        _ => true,
    };
    if bad(after, &low_shape).is_some() {
        // Half a pair: left out.
        return Escape::Whole(None, after.to_string());
    }
    if after.len() < 6 {
        return Escape::More;
    }
    match hex(&after[2..6]) {
        Some(low @ 0xDC00..=0xDFFF) => Escape::Whole(
            char::from_u32(0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00)),
            after[6..].to_string(),
        ),
        _ => Escape::Whole(None, after.to_string()),
    }
}

impl JsonStream {
    /// Reads `fragment`, the next part of the JSON; returns what arrived of
    /// each string value it reached, in order.
    /// Whether the top value has closed (or the JSON broke): nothing more
    /// of it is to come.
    pub(crate) fn finished(&self) -> bool {
        self.at == At::Done
    }

    pub(crate) fn push(&mut self, fragment: &str) -> Vec<Piece> {
        let mut pieces = Vec::new();
        for c in fragment.chars() {
            self.feed(c, &mut pieces);
        }
        if self.at == At::InString && !self.text.is_empty() {
            pieces.push(self.piece(false));
        }
        pieces
    }

    fn piece(&mut self, done: bool) -> Piece {
        Piece {
            path: self.path.clone(),
            text: std::mem::take(&mut self.text),
            done,
        }
    }

    fn feed(&mut self, c: char, pieces: &mut Vec<Piece>) {
        match self.at {
            At::Done => {}
            At::InKey | At::InString => self.string(c, pieces),
            At::Literal => {
                if c.is_ascii_alphanumeric() || matches!(c, '-' | '+' | '.') {
                    return;
                }
                self.at = At::AfterValue;
                self.feed(c, pieces);
            }
            _ if c.is_whitespace() => {}
            At::Value | At::FirstItem => self.value(c),
            At::FirstKey | At::Key => match c {
                '"' => self.at = At::InKey,
                '}' if self.at == At::FirstKey => self.close(),
                _ => self.at = At::Done,
            },
            At::Colon => self.at = if c == ':' { At::Value } else { At::Done },
            At::AfterValue => match (c, self.frames.last().copied()) {
                (',', Some(Frame::Object { .. })) => {
                    self.path.pop();
                    if let Some(Frame::Object { keyed }) = self.frames.last_mut() {
                        *keyed = false;
                    }
                    self.at = At::Key;
                }
                (',', Some(Frame::Array)) => {
                    if let Some(Step::Index(i)) = self.path.last_mut() {
                        *i += 1;
                    }
                    self.at = At::Value;
                }
                ('}', Some(Frame::Object { .. })) | (']', Some(Frame::Array)) => self.close(),
                _ => self.at = At::Done,
            },
        }
    }

    fn value(&mut self, c: char) {
        match c {
            '"' => self.at = At::InString,
            '{' => {
                self.frames.push(Frame::Object { keyed: false });
                self.at = At::FirstKey;
            }
            '[' => {
                self.frames.push(Frame::Array);
                self.path.push(Step::Index(0));
                self.at = At::FirstItem;
            }
            ']' if self.at == At::FirstItem => self.close(),
            c if c.is_ascii_alphanumeric() || c == '-' => self.at = At::Literal,
            _ => self.at = At::Done,
        }
    }

    /// The innermost container closes: it was the value of its parent.
    fn close(&mut self) {
        match self.frames.pop() {
            Some(Frame::Object { keyed: true }) | Some(Frame::Array) => {
                self.path.pop();
            }
            _ => {}
        }
        self.at = if self.frames.is_empty() {
            At::Done
        } else {
            At::AfterValue
        };
    }

    fn string(&mut self, c: char, pieces: &mut Vec<Piece>) {
        if !self.escape.is_empty() || c == '\\' {
            self.escape.push(c);
            match escape(&self.escape) {
                Escape::More => {}
                Escape::Whole(got, after) => {
                    self.escape.clear();
                    self.text.extend(got);
                    for c in after.chars() {
                        self.feed(c, pieces);
                    }
                }
            }
            return;
        }
        if c != '"' {
            self.text.push(c);
            return;
        }
        if self.at == At::InKey {
            let key = std::mem::take(&mut self.text);
            self.path.push(Step::Key(key));
            if let Some(Frame::Object { keyed }) = self.frames.last_mut() {
                *keyed = true;
            }
            self.at = At::Colon;
        } else {
            pieces.push(self.piece(true));
            self.at = if self.frames.is_empty() {
                At::Done
            } else {
                At::AfterValue
            };
        }
    }
}

#[cfg(test)]
mod tests;
