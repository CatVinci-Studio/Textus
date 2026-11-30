### Fixed

- Saves a file whose name is close to the system's length limit, instead of failing with "File name too long".
- On a Mac, renames a file whose name has an accent, such as café.md, to the same name with a capital, instead of saying the name is taken.
- When the Recycle Bin or Trash refuses a file on a network drive on Windows or Linux, the file tree asks whether to delete it for good, as on a Mac. Moving a file off a drive with no Trash says so instead of "Cross-device link". When some of the deleted items are on a drive with a Trash, only the others are deleted for good.
- Renaming or moving an open document in the file tree while it is being saved no longer brings the file back under its old name: the save goes to where the document is now.
- With Save Automatically on, an untitled document's first save never writes over a file of the same name that can't be read just then (locked, or not yet downloaded from a cloud drive); it takes the next number instead.
