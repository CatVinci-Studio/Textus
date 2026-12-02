### Fixed

- Bold, Italic, Highlight and Strikethrough (buttons, menu and shortcuts) now always do something on a selection where styles cross. A selection that starts inside bold and runs past it, made italic, becomes italic, the bold kept inside it, instead of nothing happening. A selection whose words already have the style takes it off, even with a space at its edge or an end just outside the styled text, instead of nothing happening.
