# Documents and tabs

How a document lives in a window: the tab that holds it, how it opens,
when it is saved, what protects unsaved writing, and how it closes. What a
save writes into the Markdown file is
[markdown-roundtrip.md](markdown-roundtrip.md); where the app's own files
are is [storage.md](storage.md).

## The tab

Every tab is a `DocTab` (`src/editor/document/doc-tabs.ts`), held by
`src/shell/tabs/useTabState.ts`:

| Field                                   | Means                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `path`                                  | The file, or `null` for an untitled draft.                                                                       |
| `content`, `savedContent`               | What the editor holds, and what is on disk. A tab is dirty while they differ (`tabIsDirty`).                     |
| `disk`                                  | The file's version and line endings as last read or written (`editor/document/tab-disk.ts`); `null` for a draft. |
| `sourceMode`, `splitView`               | **View › Mode**: rich, source, or source with a preview beside it (`src/editor/modes/view-mode.ts`).             |
| `reloadKey`                             | Raised to remount the editor on new text (a reload, a file replacing a draft).                                   |
| `preview`                               | Opened by a single click, to look. Its title is in italics; it is kept once written in or double-clicked.        |
| `readOnly`                              | **View › Mode › Read Only**, remembered by path (`editor/document/read-only.ts`).                                |
| `view`                                  | A plugin's view or file editor (a PDF, a board) shown instead of a document; the plugin saves its own file.      |
| `helpDoc`, `importedFrom`, `draftTitle` | A bundled guide; the Word file a new document was made from (never written); a draft's own name.                 |
| `start`                                 | The start page, shown until something opens in the tab.                                                          |

A tab with no path, no guide, no view and no text is an untouched draft
(`tabIsUntouchedDraft`): opening something there loses nothing, so it
gives way.

## Opening

Every way a file becomes a tab goes through `src/shell/useFileOpening.ts`.
`openFile(path, options)` holds the one rule of the window:

1. **Already open**: the tab that has it comes to the front. A preview tab
   opened on purpose (not another look) becomes a kept tab.
2. **A look** (`preview: true`, a single click in the file tree or a
   plugin's list): it takes the preview tab, if one is open with nothing
   written in it.
3. **An untouched draft in front** gives way: the file replaces it, unless
   `where` or a drop says otherwise.
4. **Anything else** gets a tab of its own (`openPathInTab`). Nothing
   written is ever replaced.

`where` places a new tab: `"tab"` (the default) after the others,
`"beside"` in a split next to the tab in front, `"current"` in place of the
tab in front (plugins' tabs only, `src/shell/usePluginWindow.ts`). A drop
on the documents (`drop`) opens on that side of a split.

Before a file is read as a document, `readDocument` asks whether it is
something else: a file type a plugin opens, or a Markdown file a plugin
claims by its front matter, opens in that plugin's tab; a Word document
becomes a new, unsaved document (`editor/document/word-import.ts`); a file that
isn't text offers a market plugin that opens it, or the system's app.
`asDocument` skips all of this. Reopening (Open Recent, the last session)
goes back to the last caret, kept by path and modification time
(`editor/document/last-places.ts`); a followed link's `#heading` or a plugin's
place is gone to once the tab shows (`editor/tab-jump.ts`).

Other ways in: **File › Open** and Open Recent (`openFileDialog`,
`openRecentFile`), files dropped on the window (`useFileDrop`: the first
may take an untouched draft's place, the rest get tabs, images go into the
document, a folder opens in the sidebar), files the OS opens in a running
app (`useOpenPathsPush`, the `open-paths-as-tabs` event), and followed
links and project-bar entries, which always get a tab of their own.

### At launch

`src/shell/startup-restore.ts` decides what fills a new window's blank
tab, once, in this order: the tabs the page had before a reload (kept in
sessionStorage by `editor/document/reload-tabs.ts`), a tab dragged out of another
window, recovered drafts (as extra tabs), a guide the window was opened
for, files given on the command line or by the OS, this window's documents
from the last session (`session.json`, when **Settings › Files › General › On
launch, open** is **Last documents**), and on iOS the last document.

## Saving

`src/shell/useSaveTabs.ts` does Save and Save As; both resolve `true` only
when the document reached disk.

- **Save** on a tab with a path writes it; on an untitled one it is Save
  As. Saves of one tab run one at a time, so a second never mistakes the
  first's write for an outside change.
- **The write is guarded by the tab's version** (`write_document`,
  `src-tauri/crates/files/src/disk/`): the backend writes the new text beside the file,
  then, right before renaming it into place, compares the file's version
  with the tab's. Changed by another app or gone, nothing is written and
  the user is asked whether to overwrite (or recreate) it; a no leaves the
  tab dirty. A file the app itself moved meanwhile (the tree, a plugin) is
  written at its new place, the tab following. The tab takes the version
  the write returns, so a save right behind it never sees its own write.
- **Plugins' `onWillSave`** may change the text first; the change goes
  into the editor as one undo step, so what is saved is what shows. After
  the write, plugins hear `didSave`.
- **The write** keeps the file's line endings and byte-order mark, kept
  on the tab since it was read (`editor/document/tab-disk.ts`,
  `editor/document/file-format.ts`; nothing is read to save) and goes through Rust's
  write-then-rename, which keeps the replaced file's tags, extended
  attributes, ACL and creation date (`atomic/keep_meta.rs`). Android's
  picked files are written over in place, cut after, and read back. A tracked document's file gets its original, the
  changes going beside it (`editor/document/tracked-file.ts`). A failed write says
  why, and the tab stays dirty.
- **A first save** (Save As, or an untitled draft's autosave) moves
  pictures pasted into the draft from the app's `assets/` folder into the
  document's picture folder, and takes the draft's conversations along to
  the new path.
- **Save As** suggests the first heading or line as the name
  (`editor/document/save-default-name.ts`, or the AI's title for the draft), in
  the document's folder, else the open folder, else the last one used. It
  refuses to write Markdown into a `.docx`.

### Save Automatically

**Settings › Files › General › Save automatically** (`autosave`, off by default;
`src/editor/document/autosave.ts`). With
it on, a dirty tab is written 2 seconds after typing rests, and at once on
blur, when the window hides and on a tab switch. An untitled draft gets a
file of its own in the folder open in the window, named after its title
(`editor/document/autosave-untitled.ts`, numbered rather than overwriting: each
name is claimed by `fs.createTextFile`, which never writes over a file); it
waits 30 seconds while only its first line is written, and its file
follows the title until the user names it. With no folder open, an
untitled draft is left to draft recovery. A save the user cancels at the
outside-change prompt, or one that fails, pauses autosave for that tab
until it is saved, reloaded or saved elsewhere, so the prompt shows once.

## Drafts: unsaved writing survives a crash

With **Settings › Privacy › Recover unsaved content after a crash** on
(`enableDraftRecovery`, the default),
every dirty tab is snapshotted a few seconds after typing settles, or every
30 seconds during a long burst (`src/editor/document/draft-autosave.ts`). Rust
keeps one snapshot per tab in the app's `drafts/` folder
(`src-tauri/src/commands/drafts.rs`) and deletes it once the tab is saved
or closed. What is still there at the next launch is unresolved: it opens
as recovered tabs, unless the file on disk already holds the same text.

**Keep unsaved changes when closing, without asking**
(`keepUnsavedOnClose`, off by default, needs draft recovery) closes a window
with unsaved tabs without asking, keeping them as drafts for the next
launch.

## Changes made outside Textus

The backend's disk hub (`src-tauri/crates/files/src/disk/hub.rs`) owns what the app
follows on disk: each window says, in one call holding the whole set, which
folders its tree shows open and which files its tabs hold
(`src/platform/disk-changes.ts`), and every window hears `disk-changed`:
the folders whose entries changed and each changed file with its new
version, and the window whose write it was. The system's watcher reports
what it can; where it can't (another machine's change on a network drive,
a phone) the hub looks itself, as often as the looks' own cost allows; the
app's own writes, moves and trashes are told where they happen, and their
watcher echo, finding the file as the app left it, says nothing. The
window keeps no timer. `src/shell/useExternalChangeReload.ts` compares
a changed file's version with its tab's:

- A clean tab whose file changed reloads (its `reloadKey` moves); a file
  touched but not changed (iCloud re-stamps files) only updates the version.
- A dirty tab is left alone: the next save asks before overwriting.
- A deleted file leaves the tab as it is; saving asks before recreating it.

When the app itself renames, moves or deletes a file (the file tree, the
iPhone's document list), the open tabs follow (`shell/useDocumentActions.ts`),
and links to a moved note are rewritten (`panels/files/move-links.ts`).

## Closing

- **A tab** (`useTabRemoval` in `src/shell/close-flow.ts`): autosave is
  flushed first; a clean tab closes, a dirty one gets the prompt
  (**Save**, **Don't Save**, **Cancel**; `ClosePrompt.tsx`). Closing the
  last tab closes the window, or shows the start page when that setting is
  on; on iOS the last tab stays. **File › Reopen Closed Tab** brings back
  the latest closed document.
- **A window** (`useWindowCloseGuard`): every close path - the close
  button, Close Window, Quit - flushes autosave, then prompts once for all
  dirty tabs, or keeps them as drafts with `keepUnsavedOnClose`. Pending
  settings and UI-state writes reach Rust before the window goes
  ([storage.md](storage.md#how-the-files-are-written)). Quitting asks every
  window in turn ([lifecycle.md](lifecycle.md#quitting)).
- Changes still to decide (Textus AI's proposals, the writer's tracked
  changes) are kept with the document when it closes, and come back when
  it opens again (`editor/document/undecided.ts`).

## Tabs out of sight

A document's editor is mounted only while its tab is in front of an island
(`EditorKept` in `src/shell/islands/kept.tsx`). As it goes, the tab keeps what
the next editor needs to open as this one was (`editor/tab-left.ts`): the
document, the selection and the undo history as plain data, and the place
being read (tracked as the page scrolls, since by unmount the tab is already
drawn out of front). The next editor starts from them
(`editor/opened-from.ts`, `editor/left-history.ts`): no step is applied
again, so nothing else in the editor sees an edit. What is left holds only
for the text it was left at; a tab that closes forgets it.

The editor takes the keys with `focusTabEditor` (`editor/tab-editor.ts`),
the editor's own focus, which scrolls nothing; the editor scrolls to its
caret only when a transaction asks (`editor/editor-scroll.ts`). On a phone
the app gives an editor the keys only while the keyboard is up
(`editor/take-keys.ts`): a document brought to the front is read first.

An editor's undo history is held to a size in bytes, not a count of
events (`editor/history-budget.ts`, `historyBytes` in
`platform/utils/memory-policy.ts`): past it the oldest events go, the newest always
stays. Replace All's step keeps its replacements packed - positions, one
string of their text and their mark sets (`editor/find/packed-replacements.ts`) -
so a Replace All of a long document weighs some 36 bytes a match.

The undo history also outlives the app: it is written to the app's `undo/`
folder when its tab lets go of what its editor left - the tab closes, the
window goes, or the tab's kept state no longer fits - and only when it
changed since it was read (`editor/undo-file.ts`, `onLetGo` in
`editor/tab-left.ts`); merely leaving the front sends nothing. The editor's
state is taken once as it goes, from the editor itself (`liveRef` in
`shell/document-view/useDocumentReporting.ts`), and read back for a
document opened afresh. Tracked changes, notes and proposals left in a tab
are carried the same way (`editor/document/tracked-file.ts`,
`panels/ai/revision/kept-proposals.ts`). An editor Textus AI is still working in
stays mounted out of sight until it is done (`shell/document-view/useHeldWhileBusy.ts`).
Plugin views, source views and web pages out of sight are let go after a
while that follows the machine's memory, a few of a kind at most kept
(`platform/utils/kept-loaded.ts`, `platform/utils/memory-policy.ts`).

## Drawn near the screen

What is heavy to draw is drawn only near the screen, by one rule in
`editor/lazy/` (`lazy-rules.ts`): drawn within a screen of the view, let go
four screens away. A document's weight, its text plus what each formula,
diagram, raw HTML block, picture and embedded note costs to draw, decides
how much of the rule applies. The rule has two parts:

- **Blocks** (`lazy-blocks-*`): in a heavy document, top-level blocks out
  of sight are placeholders of the room they took, measured as they are
  let go (or estimated before they were ever drawn). The caret's block is
  always drawn.
- **Heavy views** (`draw-when-visible.ts`, `drawWhileNear`): formulas,
  diagrams, rendered HTML, embedded notes and plugins' blocks. In a
  lighter document they are drawn at once; either way they are let go far
  away, holding the exact box they had.
- **Letting go waits for rest** (`SETTLE_MS`): blocks and views alike are
  let go once scrolling has stopped, by where they are then, not by an
  observer's report (WebKit on Linux may not run a frame to send one). Pictures load as the browser's
  `loading="lazy"` brings them.

Either part, drawing or letting go, is a change asked of the page's scroll
owner, which keeps what the reader sees where it is
(`ui/scroll/scroll-owner.ts`): WebKit has no CSS scroll anchoring.

Whatever copies the page or measures a place in it draws first, through
the same two calls:

- **Export and print** (PDF, HTML, and the pictures a Word export takes)
  call `drawEverything` (through `drawPending`): every block, every heavy
  view, every picture loaded.
- **Jumps** (the outline, find, links, review notes, the [TOC]) call
  `makeReachable` (inside `revealPosition`): the blocks around the target
  drawn and held while the page glides there. An editor that takes the
  keys on a jump takes them before the scroll: WebKit scrolls to the
  selection as an editor takes the focus.
- **Search, the AI and copying** read the document itself, never the page,
  so nothing needs drawing for them.

A new heavy view uses `drawWhileNear`; nothing keeps its own observer.

Each block drawn or let go is a child added to or taken from the editor,
which in a document of thousands of blocks makes the browser restyle and
lay out again. Keep that cheap: no stylesheet rule of the shape
`X:has(> Y) > *` (or `> :not(…)`, `> * + *`). In Chromium one such rule,
anywhere in the app, restyles every sibling on every child added to any
element (16 ms a block in a 5,000-block document). Say the state with a
class or attribute set by code instead.
