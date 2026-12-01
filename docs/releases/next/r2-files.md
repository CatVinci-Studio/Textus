### Fixed

- On Windows, saving no longer makes the sidebar read its folder again, and no longer makes the file search and `[[` suggestions forget the folder's files; other apps' short-lived files (an editor's swap file, Office's lock file) don't either.
- A file another app made and then removed a moment later disappears from the sidebar on macOS.
- After you move a note, an open document whose links Textus updated shows the new links at once, and saving it no longer asks about a change made elsewhere; the same for a document an AI agent wrote to while its tab was in the back.
- A file removed by another app at a name you renamed away from earlier no longer stays in the sidebar.
- Picked rows, a cut or copy and a rename in progress in the sidebar are kept when a network drive stops answering for a moment.
- Revealing a file in the sidebar no longer waits forever for a folder that has nothing new to say.
- On Linux, the Trash folders Textus makes on other drives are yours alone, a shared Trash an administrator set up is used, and files with names in no encoding are put back where they were.

### Improved

- Switching tabs and coming back to Textus no longer make link checks and `[[` suggestions read the whole folder again.
- Tabs in the back, minimised windows and Textus in the background no longer check files on network drives; a tab is checked as it comes to the front.
- A long editing session stays as quick to type in as a short one: the undo history is no longer weighed in full after every pause.
- A document's undo history kept for next time is trimmed to its share, so one long history no longer pushes out every other document's.
- A document changed by another app between opening and the first check is updated.
