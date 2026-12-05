### Fixed

- In regular expression mode, Replace writes `\n` as a new line and `\t` as a tab (`\\` for a backslash), so line breaks can be added or joined; in the rich-text view the new line is a line break. (#920)
- Red spelling underlines no longer appear by themselves under words and code in a document after it has been open a while. (#922)
