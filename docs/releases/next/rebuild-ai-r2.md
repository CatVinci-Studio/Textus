### Fixed

- A Textus AI rewrite that fixes punctuation to match your document (full-width commas in Chinese, French spacing) now shows those fixes in the proposal; before, Accept could write a fix you never saw, and accepting only some sentences lost them.
- Stopping Textus AI while it rewrites sentence by sentence keeps exactly the sentences that had finished: a sentence taken out no longer joins its paragraph to the next, and a sentence added at a paragraph's end stays in that paragraph.
- An edit Textus AI makes to a proposal you haven't decided on shows in that proposal's sentences, and accepting some of them keeps it.
- A custom AI endpoint set up to behave like a known provider no longer passes what it can't do (tools, streaming, thinking) on to that provider for the rest of the session.
- If a request fails after Textus AI has already proposed edits, those proposals stay part of the conversation, so it knows about them when you try again.
- Plugins are told to stop working on a menu item, hover card, outline, mark, text check or inline suggestion that is no longer wanted.
