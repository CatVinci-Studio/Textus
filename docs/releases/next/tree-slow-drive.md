### Improved

- The file tree opens at once on slow drives (an SMB or NFS share, a NAS, a cloud folder): closing it or switching panels and coming back shows the folders you had open right away, every open folder is read again together instead of one level after another, and a folder of thousands of files on a share lists in about a second instead of close to a minute.
- On a network drive the file tree picks up what other computers change, reading its open folders again when you come back to Textus and every few seconds while it is in front.
- Notes with many links or embedded pictures on a network drive open without walking the whole share once per link.

### Fixed

- A folder on a share that has gone away (after sleep, or with the VPN off) says it timed out after a few seconds and offers Try Again, keeping what it showed before, instead of leaving the tree waiting.
