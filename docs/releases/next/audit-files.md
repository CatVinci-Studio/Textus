### Fixed

- Saves a file whose name is close to the system's length limit, instead of failing with "File name too long".
- On a Mac, renames a file whose name has an accent, such as café.md, to the same name with a capital, instead of saying the name is taken.
- When the Recycle Bin or Trash refuses a file on a network drive on Windows or Linux, the file tree asks whether to delete it for good, as on a Mac. Moving a file off a drive with no Trash says so instead of "Cross-device link". When some of the deleted items are on a drive with a Trash, only the others are deleted for good.
- Renaming or moving an open document in the file tree while it is being saved no longer brings the file back under its old name: the save goes to where the document is now.
- With Save Automatically on, an untitled document's first save never writes over a file of the same name that can't be read just then (locked, or not yet downloaded from a cloud drive); it takes the next number instead.
- Saving keeps a file's Finder tags, other extended attributes, permissions list and creation date on a Mac, and its attributes and creation date on Windows, instead of dropping them.
- Renaming, moving or putting back a file never replaces a file that appeared at the new name meanwhile, nor a link that points nowhere. On Windows, in a folder that tells upper and lower case apart, a rename that only changes case no longer replaces another file.
- Duplicating a link copies the link under its own name, instead of copying the file it points to under that file's name.
- On iPhone, iPad and Android, a document opened from the system's Files gets the same check as on a computer: if it was changed on another device since it was opened, saving asks before writing over it.
- On Android, a document that isn't UTF-8 text is refused when opening, instead of opening with its unreadable characters replaced and saving them back. A save is read back before it counts, and an interrupted save no longer leaves the file empty.
