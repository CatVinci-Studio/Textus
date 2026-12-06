### Fixed

- Text typed with an input method (Chinese, Japanese, Korean) right after `**`, `*`, `~~` or another pair of marks goes inside the pair, so it comes out bold or italic instead of plain. (#928)
- A footnote typed by hand, `[^1]` and its `[^1]: note` paragraph, becomes a footnote instead of being saved with backslashes before its brackets. (#927)
- The window no longer goes blank with `reading 'action'` when a document is opened or switched at the wrong moment. (#926)
- The word count of a document started from the start page sits at the page's corner when the window was resized first, instead of off to one side.
