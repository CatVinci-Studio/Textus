### Fixed

- On a Mac, deletes files and folders on a drive with no Trash, such as an SMB share: the file tree asks once whether to delete them for good, as Finder does, instead of failing.
- Folding a folder in the file tree glides the folders below it up whole, instead of cutting each folder's name in half under the next one.
- After a pinch or Cmd-scroll zoom, the text stays where it lands, instead of resizing again a moment later and jumping. On a Mac, text as wide as the window no longer slides off to the left while you pinch and snaps back when you let go.
- Zen mode no longer leaves a blank band above the document: the page starts right under the window bar, as it does with tabs.
- A folded callout (`> [!note]-`) hides a picture on the line right under its title, as it hides the rest of its body.
- When a network share drops, the file tree says once, at the top, that the folder can't be found and the drive may have disconnected, instead of the same "moved or deleted" error under every open folder. What it showed before stays dimmed and can no longer be clicked, and the tree shows the share again by itself once it is back.
