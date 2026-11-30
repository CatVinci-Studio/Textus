### Fixed

- Saves a file whose name is close to the system's length limit, instead of failing with "File name too long".
- On a Mac, renames a file whose name has an accent, such as café.md, to the same name with a capital, instead of saying the name is taken.
- On Windows and Linux, a file on a network drive with no Recycle Bin or Trash can be deleted for good from the file tree after asking, as on a Mac. Moving a file off such a drive says the drive has no Trash instead of "Cross-device link". When some of the deleted items are on a drive with a Trash, only the others are deleted for good.
- Renaming or moving an open document in the file tree while it is being saved no longer brings the file back under its old name: the save goes to where the document is now.
- With Save Automatically on, an untitled document's first save never writes over a file of the same name that can't be read just then (locked, or not yet downloaded from a cloud drive); it takes the next number instead.
