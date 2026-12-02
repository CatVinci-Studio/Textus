### Fixed

- A subscript right against strikethrough (struck text ending in H, then H₂O's 2) is saved as `<sub>2</sub>` there, so the file opens again as it was, instead of showing stray tildes.
- Bold, Italic, Highlight and Strikethrough leave the inside of a subscript or superscript alone, as with code: a file can't hold them there. Selecting past it formats it whole.
