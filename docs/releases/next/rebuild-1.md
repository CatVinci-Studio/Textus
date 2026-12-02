### Fixed

- When a network drive stops answering, opening its folders again in the file tree no longer piles up waiting reads until saving and other file work stall: a folder still being read is waited on, not read a second time.
- In Research, a section being written shows as it streams even when the model's answer mentions "markdown" before the section's text.
- A plugin that runs agents can no longer be installed for iPhone and iPad, and one that adds agents must ask for the agents permission, as Settings already said. A plugin with files.write may add embeds, which only files.read allowed before. Plugins can open Obsidian's shared settings files (such as `.obsidian/app.json`) the same way everywhere.
- On Android, web pages and plugin views shown inside Textus can no longer change the system bars or the back gesture.
- On Windows, scrolling through a long document zoomed in no longer makes the text above the screen collapse, so reading back up lands where it should.
