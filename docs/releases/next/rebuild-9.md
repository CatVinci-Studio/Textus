### Fixed

- In a Korean interface, text in the AI panel, plugin cards and error notes now breaks only between words, as the rest of the app does.
- The AI composer grows with its text line by line without a scrollbar flickering in, Chinese and Japanese lines included, and its hint never gets cut off in a narrow panel.
- A text font you chose on the Mac is always drawn from its own files, so it no longer falls back to the system's font when the web view can't find it by name.
- On Android, Textus now knows when a hardware keyboard is connected: tapping a tab gives the document the keys at once, as on an iPad.
- On iPhone, iPad and Android, the page settles over the keyboard as soon as it comes up: the line being typed is brought into view without a pause, and opening the AI panel with the keyboard up no longer waits for a timeout.
- Picking a / skill in the AI composer with a finger no longer drops the keyboard, and a swipe across the list never picks one.
- With a Chinese or Japanese input method, a bracket or quote you commit gets its partner, and a committed 【】 becomes a task box, as soon as the text is in, in the same order every time, instead of after a short wait that differed between features.
- A Japanese, Korean or Traditional Chinese document is drawn in that language's own fonts whatever language the interface is in: a Japanese text in an English interface no longer takes Chinese glyph shapes, and Chinese and Japanese text gets full-width “ ” … — in the editor.
