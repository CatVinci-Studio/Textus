### Fixed

- Quotes pair like brackets again on macOS: typing `"` puts in both quotes with the caret between, and typing the closing one steps over it, so two quotes make two and four make four. This holds with an input method too, and with the system's smart quotes on, which no longer turn them into a mix of straight and curly quotes.
- A bracket or quote committed by a Chinese or Japanese input method on macOS is paired, or stepped over, as soon as it is committed instead of at the next character you type.
