### Improved

- Replace All on a long document and undoing it many times no longer makes Textus keep using more memory: undo history is kept by its size rather than by its number of steps, and a Replace All takes a small fraction of the memory it did. More small steps can now be undone.
- Switching between many open tabs keeps each one as you left it while memory allows, and lets the ones unseen longest go first when it doesn't; switching tabs no longer rewrites a document's undo history to disk each time.
- Find and Replace in a long document uses less memory while the bar is open.
- Pasting a large screenshot or picture takes less memory while it is saved.
- Textus gives back memory it was keeping only to be quick (rendered formulas, diagrams, the reference library's search index) when the system runs short.

### Fixed

- In the macOS app, a tab left right after it opened sometimes came back read again from scratch instead of as it was left.
