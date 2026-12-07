# Moves

One line for each thing brought back from `old/` (1.4.11): what, from
where, why it was written that way, and what was left behind and why.

## Step 0: the empty tree

| What                                            | From                                                | Why it was so                                                   | Left behind                                                                                                                             |
| ----------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| App icons                                       | `old/src-tauri/icons/`                              | The bundle and the tray name them by path                       | Nothing                                                                                                                                 |
| `rust-toolchain.toml`                           | `old/src-tauri/`                                    | rustup installs rustfmt and clippy for everyone                 | Nothing                                                                                                                                 |
| Lockfiles                                       | `old/package-lock.json`, `old/src-tauri/Cargo.lock` | Same versions as 1.4.11; unused entries pruned by npm and cargo | Every dependency not yet used                                                                                                           |
| Build targets `chrome105`, `safari16`           | `old/vite.config.ts`                                | The oldest webviews Textus runs in                              | The KaTeX font, colour-mix, chrome-scale, startup-budget, CSP and notices plugins: each returns with what it serves                     |
| Boot background in `index.html`                 | `old/index.html`                                    | A new window must not flash white in dark mode                  | `--boot-bg` and `data-theme` from Rust's boot script: returns with themes (step 7)                                                      |
| Release profile                                 | `old/src-tauri/Cargo.toml`                          | Halves the download (36.2 to 16.5 MB, 1.0.4)                    | Nothing                                                                                                                                 |
| `windows_subsystem` in `main.rs`                | `old/src-tauri/src/main.rs`                         | No console window on Windows                                    | Portable mode, the Linux renderer choice, the CLI: return with their features                                                           |
| Lint rules `no-explicit-any`, `exhaustive-deps` | `old/eslint.config.js`                              | Unknown shapes are narrowed where read                          | The layer rules (now `scripts/check-layers.mjs`); the react-hooks rules switched off for Milkdown adapters, until an adapter needs them |
| The idea of one `npm run check`                 | `old/scripts/check.mjs`                             | CI and a developer run the same thing                           | `check:quick`, `check:native`, `check:repo` and their eleven scripts                                                                    |

Not yet decided, still in `old/`: the Windows application manifest in
`build.rs` (test binaries exit at start without it on MSVC; returns with
the first Rust test that links a Windows dialog), `macOSPrivateApi`
(transparent drag window), the asset protocol and its deny list, file
associations, the updater key and endpoint, the dev docs
(`old/docs-dev/`), and the links to them in `CONTRIBUTING.md` and
`docs/README.md`.

## The whole app, by folder

Everything else in 1.4.11's `src` moved at once, each folder to its
layer: the old code was already layered, with about 190 imports pointing
the wrong way out of some 2,500 files, and almost none of it dead.

- to `platform/`: `platform`, and `utils`, `i18n`, `storage`, `prefs`,
  `lazy` as folders in it
- to `ui/`: `engine` (as `ui` itself), `theme`
- to `editor/`: `editor`, `document`, `clipboard` (as `clipboard-note`)
- to `shell/`: `app` (as `shell` itself), `document-view`, `onboarding`,
  `mobile`, `help`, `playground`, `dev`; `registry` went to `ui/registry`
- to `panels/`: `ai`, `files`, `settings`, `plugins`, `export`

| What                                                                | From                                                | Why it was so                                                              | Left behind                                                                |
| ------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The tables every layer fills (commands, menus, sidebar tabs, marks) | `old/src/registry/`, now `src/ui/registry/`         | Plugins and panels add to what the shell draws                             | Nothing                                                                    |
| Link reading and writing, block ids                                 | `old/src/files/link-*`, now `src/editor/links/`     | Written for the file tree's renames, used by plugins too                   | Nothing                                                                    |
| Margin notes by path, a writer's own notes                          | `old/src/ai/margin/`, now `src/editor/notes/`       | Notes began as the assistant's; a writer's own and a plugin's use the same | The rest of the margin, still in `panels/ai/margin/`                       |
| The kinds of file plugins add                                       | read from the plugin store by `files/document-name` | One place asked every running plugin's manifest                            | The reach upward: the store now writes `editor/document/document-kinds.ts` |
| Bundled guides' text                                                | `old/src/document/doc-tabs.ts`, now `shell/help/`   | A tab's model also loaded what a help tab shows                            | Nothing                                                                    |
| The dev shim of the backend                                         | `old/src/dev/`, now `src/shell/dev/`                | It stands in for Rust in the browser, and knows panels to do it            | Nothing                                                                    |

## Zoom

| What                           | From                                                 | Why it was so                                        | Left behind                                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A tab's zoom and its steps     | `old/src/engine/zoom/`, now `src/ui/zoom/`           | Each tab keeps its own zoom; a pinch lands on a step | CSS `zoom` on the column: engines disagree on what a zoomed box measures. The zoom is now the type's size and every document length times it (`vite.doc-zoom.ts`) |
| Holding the text under a pinch | `old/src/app/useZoom.ts`, now `src/shell/useZoom.ts` | The line under the fingers stays there               | The drawn pinch picture (`live-pinch`, `pinch-picture`) and the zoomed-rect probe (`zoomed-rects`): every step is laid out, so nothing is drawn ahead of it       |

## Pictures

| What                     | From                                                               | Why it was so                                         | Left behind                                                                                             |
| ------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Storing a new picture    | `src/editor/images/image-store.ts`, `src-tauri/src/commands/fs.rs` | Paste, drop, a picked file and an AI picture all save | A name rule that only held for uploads: the name is now asked for in one place, for a folder or a host. |
| What a stored one writes | `storedMarkdown` in `src/editor/images/image-store.ts`             | A vault that writes wiki links gets `![[…]]`          | The AI's own writing of the link, which dropped the vault's embed.                                      |
| Insert > Image…          | `src/editor/images/insert-image.ts`                                | A picture could only be pasted or dragged in          | Nothing: it is new.                                                                                     |

## Revisions

| What                      | From                                    | Why it was so                                        | Left behind                                                                                 |
| ------------------------- | --------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| A change's look           | `src/editor/editor-pending.css`         | The AI's changes and the writer's own are read alike | The writer's own second set of rules (`own-*` in `margin-marks.css`) and its own hot class. |
| The ✓ / ✕ beside a change | `src/panels/ai/revision/change-pick.ts` | One change is decided where it stands                | The second builder in `own-revision-plugin.ts`.                                             |

## Links

| What                                     | From                                                             | Why it was so                                                                 | Left behind                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Two-way links and tags come with the app | `src-tauri/builtin-plugins/`, `src-tauri/src/plugins/builtin.rs` | `[[` completion, embeds and the links panel were a plugin to find and install | Nothing rewritten: the plugin itself is put in at the first start, on, and is from then on a plugin like any other. |

## Motion

| What                         | From                                   | Why it was so                                                   | Left behind                                                                                   |
| ---------------------------- | -------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The docked AI panel's styles | `panels/ai/chat/panel/agent-panel.css` | Textus AI was once a panel beside the editor, sliding in itself | Removed: Textus AI is a tab on an island, the frame clock places it; nothing drew the element |

## Settings

| What                                    | From                                                                  | Why it was so                                                                       | Left behind                                                                                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every setting's line                    | `src/platform/prefs/settings-table/`                                  | A default was in one file, its check in another, its row in a page, twice if Common | `DEFAULT_SETTINGS` in `settings-types.ts`; the per-key choice checks in `settings-normalise.ts`.                                                                                 |
| The Settings pages                      | `src/panels/settings/pages/TablePage.tsx`, `sections/custom-rows.tsx` | Each page wrote its groups and rows out                                             | `GeneralPage`, `SystemPage`, `CommonPage`, `EditorPage`, `AppearancePage`, `ChatWritingPage`, `MemoryPage`, `McpPage`; Models, About, Skills, Shortcuts are rows in `sections/`. |
| How the document reads, from its corner | `src/shell/islands/display-menu.ts`                                   | Text size, column width and theme were changed in Settings only                     | Nothing: the word count, pressed, lists the table's own choices for the same settings.                                                                                           |

## Commands

| What                                 | From                                                           | Why it was so                                                                                  | Left behind                                                                                                                                            |
| ------------------------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every command's name, title and keys | `src/platform/commands/commands.json`                          | The menu bar had a table; the keys with no menu item were lists in the keys' code              | `src/ui/registry/menu/menu.json`; the defaults in `shortcut-defaults.ts`; `HEADING_KINDS`, `NEW_FILE_TOO`, F6 and F11 in `useGlobalShortcuts.ts`.      |
| What every command does              | `src/shell/commands/runners.ts`                                | Each menu item had a listener, each rebindable key an entry in one of four lists               | The listeners in `menu-bridge.ts`; `app-actions.ts`; `KEY_EVENTS`, `SIDEBAR_KEYS` in `useGlobalShortcuts.ts`; `runLocalMenuAction`.                    |
| When a command is there, off, ticked | `src/ui/registry/menu/command-state.ts`                        | The drawn menu kept three tables of its own                                                    | `LEFT_OUT`, `DISABLED`, `nativeMenuChecks` in `app-menu-model.ts`.                                                                                     |
| The app's commands, registered       | `src/ui/registry/commands.ts`, `shell/commands/useAppCommands` | Only plugins' commands were registered; a button sent itself a menu event to run the app's own | `emitToThisWindow("menu-…")` in the start page, the rail, Settings and the plugin pages: they call `runAppCommand`. A plugin still sees only plugins'. |
| Zoom's menu items                    | `ZOOM_EVENT` (`platform/utils/events.ts`)                      | `useZoom` listened for the menu's window events itself                                         | Its three `menu-zoom-…` listeners.                                                                                                                     |

## Panels

| What                         | From                                                                                | Why it was so                                                                            | Left behind                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Every panel, registered once | `src/shell/panels.ts`: `frame/sidebar-tabs.tsx` and `tabs/page-panels.tsx` together | The sidebar's panels were a list; the pages that are tabs were a chain of `page === "…"` | `renderPage`'s branches in `App.tsx`; `CreateTabPage`, `SettingsTabPage`, `PluginTabPage` in `SettingsLayer.tsx`. |
| A panel taking the keyboard  | `takesKeyboard` on its registration                                                 | Search alone had a request of its own (`searchFiles`, `searchFocusRequest`)              | `id === "search"` in `App.tsx`; `useSearchRequest`: now `usePanelCalls`, `showPanel(id)` for any panel.           |
| The panel a folder opens in  | `showsFolder` on its registration (`FOLDER_PANEL`)                                  | `"tree"` was written where a folder opens and where a tab is shown in its folder         | The two literals.                                                                                                 |

## Typing rules

| What                                          | From                                                                                                                                           | Why it was so                                                                                                        | Left behind                                                                                                                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| What a typed key makes of the text            | `src/editor/typing/typing-rules.ts`: one table, a rule a line (`when`, `becomes`, `run`), in five groups                                       | Marks, brackets, formulas, task boxes and block keys were five plugins, each with its own handlers and its own order | `marks/md-span-autopair-plugin.ts`, `keys/bracket-autopair-plugin.ts`, `math/math-autopair-plugin.ts`, `cjkTaskInputPlugin` in `markdown/task-list-plugin.ts`, `keys/block-keys-plugin.ts`, `keys/list-backspace-plugin.ts`.         |
| The runner of the table                       | `src/editor/typing/typing-plugin.ts`, in the editor once per stage (`"inline"`, `"block"`)                                                     | Each plugin read text input, Enter, Backspace and compositions itself                                                | The five plugins' `handleTextInput`, `handleKeyDown` and composition handlers.                                                                                                                                                       |
| Enter in a list item, on a quote's empty line | The rules "list: Enter in an item" and "quote: Enter on an empty line"                                                                         | They were Milkdown's keymaps alone, outside any list of ours                                                         | Nothing: the keymaps are still there, asked after the table.                                                                                                                                                                         |
| A formula's edge misread by the engine        | The rule "mark: typed at an edge"                                                                                                              | The formula plugin had the same check, never reached behind the marks'                                               | `redirectMisattributedInput` in the formula rules.                                                                                                                                                                                   |
| The typing tests                              | `src/editor/typing/cases/*.ts`: Markdown in, keys, Markdown out; `typing-rules.test.ts` plays them, an input method's in three engines' orders | Each test drove the editor by hand                                                                                   | Most of `md-span-autopair-plugin.test.ts`, `bracket-autopair-plugin.test.ts`, `shift-enter.test.ts`, `code-enter-twice.test.ts`, and the rows of `markdown-keys.test.ts` and `task-list-plugin.test.ts` that are rules of the table. |
| The Shift-with-Enter window                   | `SHIFT_WITH_ENTER_MS` in `platform/utils/timing.ts`                                                                                            | It was a constant of the block keys plugin                                                                           | `SHIFT_OVERLAP_MS`.                                                                                                                                                                                                                  |
