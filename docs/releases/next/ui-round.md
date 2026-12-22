### New

- **Settings › Appearance › Show the panel name in the sidebar** draws the panel's name above it again, as before 1.5.0.
- Plugins can draw a code block at the interface's text size, unaffected by the document's zoom and text size, and as wide as the text column at 100% zoom for the chosen content width (the whole editor at Full), whatever the zoom (plugin API 1.14: `zoom: "fixed"` and `width: "full"` on `codeBlocks`).

### Fixed

- A horizontal rule's drag handle stands on the rule's line and stays while you move the mouse to it, so you can drag the rule or open its menu. (#963)
- Your own CSS for code fonts, such as `code` or `.source-view { font-family: … }`, now applies in source mode and over a theme made in the theme workshop.
- A plugin's code block (a diagram, a chart) zooms with the document at the right size: its text grew by the zoom twice, too large when zoomed in and too small when zoomed out.
