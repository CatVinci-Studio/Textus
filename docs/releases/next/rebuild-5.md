### Improved

- Saving never writes over a change another app made to the file since you opened it, even one made while the save was being written: you're asked first, as before, and a file renamed in the sidebar while it saves is saved under its new name.
- A document changed by another app updates as soon as the change happens, with no checking every moment in the background; on a network drive Textus checks less often the slower the drive answers.
- A folder on a drive that stops answering, or that is disconnected, comes back in the sidebar on its own as soon as the drive answers again, and the sidebar says which drive went away without guessing from where drives are usually mounted.
- The file search, `[[` suggestions and links to pictures see new and removed files as soon as they change, instead of after a while.
