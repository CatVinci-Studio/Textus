//! Whether a setting's `when` reads as a when clause: "key", "!key",
//! "key == value", "key != value", joined with && or || and grouped in
//! brackets. The grammar the window evaluates it by
//! (`src/panels/plugins/contributions/when.ts`); only reading it is checked here.

#[derive(PartialEq)]
enum Token {
    Op(&'static str),
    Word,
}

fn tokens(source: &str) -> Vec<Token> {
    const OPS: [&str; 7] = ["&&", "||", "==", "!=", "!", "(", ")"];
    let mut out = Vec::new();
    let mut rest = source;
    while let Some(c) = rest.chars().next() {
        if c.is_whitespace() {
            rest = &rest[c.len_utf8()..];
        } else if let Some(op) = OPS.iter().find(|op| rest.starts_with(**op)) {
            out.push(Token::Op(op));
            rest = &rest[op.len()..];
        } else if c == '\'' || c == '"' {
            // Quoted: up to the same quote, or the end.
            let after = &rest[1..];
            rest = after.find(c).map_or("", |end| &after[end + 1..]);
            out.push(Token::Word);
        } else {
            // Up to the next space or operator character; one such
            // character on its own is a word too.
            let end = match rest.find(|c: char| c.is_whitespace() || "!=&|()".contains(c)) {
                Some(0) => c.len_utf8(),
                Some(e) => e,
                None => rest.len(),
            };
            out.push(Token::Word);
            rest = &rest[end..];
        }
    }
    out
}

struct Reader {
    list: Vec<Token>,
    at: usize,
}

impl Reader {
    fn peek(&self, op: &str) -> bool {
        matches!(self.list.get(self.at), Some(Token::Op(o)) if *o == op)
    }
    fn or(&mut self) -> Option<()> {
        self.and()?;
        while self.peek("||") {
            self.at += 1;
            self.and()?;
        }
        Some(())
    }
    fn and(&mut self) -> Option<()> {
        self.not()?;
        while self.peek("&&") {
            self.at += 1;
            self.not()?;
        }
        Some(())
    }
    fn not(&mut self) -> Option<()> {
        if self.peek("!") {
            self.at += 1;
            return self.not();
        }
        if self.peek("(") {
            self.at += 1;
            self.or()?;
            if self.peek(")") {
                self.at += 1;
            }
            return Some(());
        }
        self.word()?;
        if self.peek("==") || self.peek("!=") {
            self.at += 1;
            self.word()?;
        }
        Some(())
    }
    fn word(&mut self) -> Option<()> {
        let word = self.list.get(self.at) == Some(&Token::Word);
        self.at += 1;
        word.then_some(())
    }
}

pub fn readable(clause: &str) -> bool {
    let mut reader = Reader {
        list: tokens(clause),
        at: 0,
    };
    reader.or().is_some() && reader.at >= reader.list.len()
}

#[cfg(test)]
mod tests {
    use super::readable;

    #[test]
    fn reads_what_the_window_evaluates() {
        for ok in [
            "legend",
            "!legend",
            "style == dark",
            "style != 'dark mode'",
            "a && (b || !c)",
            "(a",
        ] {
            assert!(readable(ok), "{ok}");
        }
        for bad in ["", "a ==", "&& a", "a b", "a || "] {
            assert!(!readable(bad), "{bad}");
        }
    }
}
