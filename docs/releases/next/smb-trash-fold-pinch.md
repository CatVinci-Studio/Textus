### Fixed

- On a Mac, deletes files and folders on a drive with no Trash, such as an SMB share: the file tree asks once whether to delete them for good, as Finder does, instead of failing.
- Folding a folder in the file tree glides the folders below it up whole, instead of cutting each folder's name in half under the next one.
- After a pinch or Cmd-scroll zoom, the text stays where it lands, instead of resizing again a moment later and jumping. On a Mac, text as wide as the window no longer slides off to the left while you pinch and snaps back when you let go.
- Zen mode no longer leaves a blank band above the document: the page starts right under the window bar, as it does with tabs.
- A folded callout (`> [!note]-`) hides a picture on the line right under its title, as it hides the rest of its body.
- When a folder in the file tree can't be read, the tree says plainly why in its place, instead of the same "moved or deleted" error under every open folder over its old, dimmed rows: a network drive that disconnected is named ("Exams" is disconnected), a drive that stops answering says so, and only a folder that is really gone says it was moved, renamed or deleted. The tree reads it again by itself and shows it once the drive is back.
- A pinch or Cmd-scroll zoom below pictures no longer jumps away a moment after it lands: each picture above the screen, grown by the zoom, scrolled the page once more as if it had just loaded.
