### Fixed

- Opens Markdown and text files saved as GBK or GB18030 (Chinese files from Windows Notepad and older editors) and as UTF-16, instead of saying they aren't text documents. They are saved back in their own encoding, which the document's corner shows; click it to convert the file to UTF-8 on its next save. Search, the AI and plugins read them too.
- Opens Chinese files Windows Notepad saved as ANSI that contain a euro sign (€) too, and saves them back byte for byte. If you type a character such a file can't hold, such as an emoji, Textus asks before saving it as UTF-8 instead of changing the character.
