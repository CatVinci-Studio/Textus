# Architecture

Textus 1.5 is being rebuilt from an empty tree. The 1.4.11 code is in
`old/`, not built, kept only to read and move from. A thing comes back
when three questions have answers: who uses it, is there a simpler way,
where is its test. Each move is a line in [moves.md](moves.md).

## Layers

`src/` has five layers. A layer imports from itself and the ones under it,
never from one above. `import type` may point upward.

| Layer       | What it is                                                                         |
| ----------- | ---------------------------------------------------------------------------------- |
| `shell/`    | The window, the panels it calls up, tabs, menus and shortcuts                      |
| `panels/`   | Files, search, outline, AI, settings, plugins: each one entry in the shell         |
| `editor/`   | The document, Markdown in and out, typing rules, blocks. Knows no AI and no plugin |
| `ui/`       | Colour and size tokens, controls, motion                                           |
| `platform/` | The only way to Rust; what differs between systems, as data                        |

The panels have the same kind of order among themselves, top first:
`settings`, `ai`, `files`, `plugins`, `export`. Settings shows what every
panel has to set; the assistant and the file tree show what plugins add;
plugins hand pages to export.

What a lower layer needs from a higher one, the higher one writes into a
table below itself: commands, menus and sidebar tabs in `ui/registry/`,
the kinds of file plugins add in `editor/document/document-kinds.ts`.

Also: only `platform/` imports `@tauri-apps/*`; nothing imports `old/`;
from outside `src/` only `package.json` and the app's icons.
`scripts/check-layers.mjs` enforces all of it.

## Interfaces

What one layer offers the ones above, each in one place:

| Interface                     | Where                                     |
| ----------------------------- | ----------------------------------------- |
| Commands, menus, sidebar tabs | `src/ui/registry/`                        |
| Kinds of file plugins add     | `src/editor/document/document-kinds.ts`   |
| Settings                      | `src/platform/prefs/`                     |
| Backend                       | `src/platform/bindings/` (generated)      |
| Plugin API                    | `src/plugin-api.ts`, `src/panels/plugins` |

## Rust

`src-tauri/` is a thin layer: a command calls a library and hands the
result to the window. The libraries are `src-tauri/crates/files`, `ai`,
`plugins` and `export`, none of which depends on Tauri; the table under
[Backend](#backend-src-tauri) says what each holds.

## Checks

`npm run check` is everything CI runs (`scripts/check.mjs`): format,
layers, types, lint, unit tests, the build, then rustfmt, clippy and the
Rust tests.

## UI layering

Inside the interface, a second, finer order: **tokens → styles →
components → patterns → features**. A layer never re-defines a value an
earlier one defines, and never imports from a later one. The design rules
for each are in [design-language.md](../design/design-language.md).

| Layer      | Today                                                                                                 | Holds                                   |
| ---------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Tokens     | `src/ui/tokens/base.css`, `design-system.css` (variables), `motion.css`                               | Role tokens and their derivation        |
| Styles     | `src/ui/tokens/design-system.css` (controls, states), `src/panels/plugins/host/runtime/plugin-ui.css` | Control looks and states, once          |
| Components | `src/ui/controls/*.tsx` (`Select`, `Tooltip`, `ContextMenu`, `app-dialog`, `InfoTip`, `icons`)        | React wrappers; no own colours or sizes |
| Patterns   | Settings rows, the sidebar, menus, the command palette                                                | Arrangements of components              |
| Features   | `src/editor`, `src/panels/ai`, `src/panels/files`, `src/panels/settings`, `src/panels/plugins`…       | Compose the layers above                |

Held by tests: `scripts/rules/theme-reach.test.ts`,
`scripts/rules/motion-tokens.test.ts`, `motion-properties.test.ts`,
`style-invalidation.test.ts`, `e2e/a11y.spec.ts`, and the contrast tests in
`src/ui/tokens/palette.test.ts`.

Planned, not built: a layout that gives each layer a folder of its own
(`src/ui/tokens/`, `styles/`, `icons/`, `components/`, `patterns/`, with
`panels/plugins/host/` injecting tokens, styles and icons into plugin pages),
moved file by file as files are touched; a Stylelint configuration banning
literal colours, px font sizes, off-grid spacing, raw radii and raw
durations, offered to plugin authors too; a test that every public token
resolves in every built-in theme; and a component gallery page in dev mode
that is also the visual regression target.

## The plugin system

`src/panels/plugins/` runs plugins in sandboxed frames and registers what they
add into the app's own registries (`ui/registry/commands.ts`,
`shell/frame/sidebar-tabs.tsx`, `ui/layout/store.ts`, the editor's extension
points). Its folders, by job:

| `plugins/`       | Holds                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `host/`          | Running a plugin: the sandboxed frames, the runtimes put in them (`runtime/host-*.js` joined by `host-runtime.ts`, `text*.js`, `webview-*.js` joined by `webview-runtime.ts`), the broker that answers every call (`broker*.ts`), the RPC. |
| `contributions/` | The registries of what plugins add: commands and menus, code blocks, decorations, completions, hover cards, links, lists, AI tools, before-save.                                                                                           |
| `views/`         | What draws plugins: webviews, lists, web pages, forms, floating views, the theme given to a page.                                                                                                                                          |
| `store/`         | What is installed and how: manifests, the catalog, records and their state, permissions, settings, logs, export, migration, offers.                                                                                                        |
| `workspace/`     | What plugins know of the folder: the metadata index, globs.                                                                                                                                                                                |
| `background/`    | Scheduled jobs and the hidden background host window that runs them when no editor window is open (desktop).                                                                                                                               |

At its top: `manager.ts` (records, install, on and off; the loader),
`app-bridge.ts` (what the window lends plugins, and `emitPluginEvent` for
what they hear), `api-permissions.ts` (the one table of which call needs
which permission, read by the broker and the install check),
`panels-state.ts` and `ai-state.ts` (what plugins hear of the window's
panels and of Textus AI) and `plugin-uri.ts`. The window's side of the
bridge is `shell/usePluginWindow.ts`; a plugin Textus AI writes in a reply
is read in `panels/ai/chat/reply-plugin.ts`.

The public API is `docs/dev/textus.d.ts`; [plugins/](plugins/README.md) is
the plugin author's guide, and [recipes.md](recipes.md#add-a-plugin-api-call)
says how a call is added.

## Talking to the backend

The frontend reaches Rust only through `src/platform/`:

- **`ipc.ts`** exports one object per area (`fs`, `drafts`, `session`,
  `ai`, `exportDoc`, …); the areas are split over `ipc-app.ts`,
  `ipc-files.ts`, `ipc-plugins.ts`, `ipc-auth.ts`, `ipc-schedule.ts` and
  `ipc-ai-types.ts`, and `ipc.ts` re-exports them.
- **`backend.ts`** is the one way to Rust: the generated functions in
  seven groups (`backend.files`, `.window`, `.settings`, `.ai`, `.plugins`,
  `.export`, `.app`), each throwing an `IpcError` that names its command.
  `backend-bytes.ts` names the few commands that answer raw bytes, which
  no function is generated for; `native-files.ts` is the mobile group
  (Swift and Kotlin answer it). No other file calls a command by name
  (`scripts/rules/backend-calls.test.ts`).
- **`ipc-call.ts`** wraps a backend function for where it may not run:
  `aiCommand` refuses while Textus AI is off; `desktopQueryCommand`
  answers a fallback and `desktopActionCommand` rejects on iOS, where
  desktop-only commands aren't registered.
- **`bindings/*.ts`** are generated from the Rust commands by tauri-specta
  (`src-tauri/src/bindings/<group>.rs` lists the commands of each file).
  Never edit them: `npm run bindings` writes them again, and `cargo test`
  fails while they are out of date. A command whose arguments specta can't
  describe (struct inputs, raw bytes, iOS-only) is called with `call`.
- **`events.ts`** listens to events Tauri sends this window or webview, and
  sends events to other windows.

[recipes.md](recipes.md#add-a-backend-command) walks through a new command
end to end.

## CSS

- Component CSS lives next to its component and is imported by it. It
  reads tokens only - colours (`--ui-*`, `--doc-*`), shapes (`--shape-*`),
  text roles (`--text-*`), control heights, spacing and motion - by the
  rules in [design-language.md](../design/design-language.md); a raw
  colour, radius or font size is a review comment.
- The main window's own layout is `shell/App.css`, a list of `@import`s in
  cascade order: the base tokens, then the window bar, sidebar, tabs, text
  column, notices, dialogs, sidebar panels, print rules and modes. Later
  files win ties, so keep print rules after what they hide and the modes
  last. Each piece lives in the folder of the feature it styles.
- The document's look is `ui/theme/content-base.css` (a cascade layer, so an
  imported Typora theme or the user's Custom CSS wins over it) and
  `editor/milkdown-theme.css` (what makes the editor work: carets, markers,
  previews - not in the layer, so a theme can't break them).
- An imported theme is CSS text: `theme-import.ts` inlines its `@import`s
  and assets, `typora-compat.ts` adapts Typora selectors,
  `legacy-variables.ts` reads pre-1.3 variable names under today's, and
  `ui/tokens/palette.ts` reads its colours to tint the window around it.

## Backend (`src-tauri/`)

| Path                                                                                                                    | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.rs`, `src/lib.rs`, `src/invoke_handler.rs`                                                                    | The entry (`main` asks the CLI first) and app setup: plugins, state, `desktop_builder` and `desktop_setup`; `invoke_handler.rs` holds the one command list (shared commands, then `#[cfg(desktop)]` ones).                                                                                                                                                                                                                                                                                                                                |
| `src/app_handle.rs`, `app_dirs.rs`                                                                                      | What the libraries ask of the app, said once in `setup`: how its windows are reached and links opened (`files::host`), where its own folders are (`files::own`). `plugins::tell_ai()` (`src/plugins/mod.rs`) gives `ai::host` and `plugins::host` theirs.                                                                                                                                                                                                                                                                                 |
| `src/commands/`, `src/ai/`, `src/auth/`, `src/mcp/`, `src/plugins/`, `src/conventions/`, `src/agents.rs`, `src/disk.rs` | The commands the frontend calls, one file per area, each beside a re-export of its library module: a command hands what the window gave to the library and gives back the answer. A window, a channel or a raw body is turned into a label, an `ai::sink::Sink` or bytes here.                                                                                                                                                                                                                                                            |
| `src/bindings.rs`                                                                                                       | The generated `src/platform/bindings/*.ts` files and the test that keeps them current; `src/bindings/<group>.rs` lists which commands go into each.                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/settings.rs`, `src/settings/`, `boot.js`                                                                           | The settings commands, what follows a change outside the windows (theme, proxy, tray), the windows' backgrounds, and the boot script every webview gets ([storage.md](storage.md)). The stores are `files::settings`.                                                                                                                                                                                                                                                                                                                     |
| `src/editor_windows.rs`, `window_frame.rs`                                                                              | Editor windows: built with each platform's chrome, numbered, opened and reopened (`build_main_window`, `open_new_window`, `reopen_without_windows`), and where a window opens.                                                                                                                                                                                                                                                                                                                                                            |
| `src/window_notes.rs`                                                                                                   | macOS: AppKit's window notifications for every window. An observer that calls Tauri runs a run-loop turn later: AppKit posts some from inside Tauri's own window calls, where a Tauri call panics (#828).                                                                                                                                                                                                                                                                                                                                 |
| `src/launch.rs`                                                                                                         | Files the app is asked to open, held until a window is ready (`PendingOpenPaths`, `queue_paths_to_open`, `paths_from_argv`).                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/menu.rs`, `src/menu/`                                                                                              | The native menu bar: ids and the id → `menu-<id>` event dispatch in `menu.rs`; `build.rs` builds it, `state.rs` keeps labels, checks and accelerators between rebuilds, `recent.rs` Open Recent (it listens to `files::recents`), `dock.rs` the Dock menu, `plugins.rs` plugins' items.                                                                                                                                                                                                                                                   |
| `src/tab_drag.rs`                                                                                                       | Tabs dragged between windows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/background/`                                                                                                       | Background mode (desktop): whether closing the last window keeps the app running, and the tray icon ([lifecycle.md](lifecycle.md)).                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/plugins/scheme.rs`, `src/plugin_links.rs`                                                                          | The `textus-plugin:` scheme the plugins' pages load from, and `textus://` links handed to a plugin.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/schedule/`                                                                                                         | Plugins' scheduled jobs and notifications, and the hidden `background-host` window that runs them with no window open (desktop).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `src/cli/`                                                                                                              | The `textus` terminal command ([cli.md](cli.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/webview_memory.rs`                                                                                                 | Windows: a minimized window's WebView2 is asked to use less memory.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/distribution.rs`                                                                                                   | Which channel installed this build.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `crates/files/`                                                                                                         | Everything on disk, with no Tauri in it: safe writes (`atomic`), the disk model and its hub of changes (`disk`), the one folder walk (`walk`), the tree's operations and the Trash, drafts, undo files, recents, the settings, UI state and history stores (`settings`), what a folder says about how it is written (`conventions`), the Markdown of PDF, Word, PowerPoint, spreadsheet, EPUB, RTF and HTML files (`extract`), Word import, system fonts, links the system opens, and what it asks of the app (`host`, `own`, `runtime`). |
| `crates/ai/`                                                                                                            | Textus AI: the client and agent loop, tools, the providers' catalog, memory, the paper writer (`paper/`), built-in skills, writing conventions and grammar rules (`rules/`), project files, attachments, the writer's own notes and what is kept for a document, provider sign-in and keys (`auth/`), MCP servers (`mcp/`, desktop), requests through the app's proxy (`net`), the identity passed to `aicompat` (`app_identity`).                                                                                                        |
| `crates/plugins/`                                                                                                       | The plugins' backend: installed plugins and their state, the built-in ones (embedded by `build.rs`), the catalog, installing, their files, storage and secrets, AI tools, the metadata index, scripts, the agents they start, themes and the theme gallery, download counts (`ext_stats`). Each permission is checked again here. Its commands are registered by `with_plugin_commands!` in `src/plugins/mod.rs`.                                                                                                                         |
| `crates/export/`                                                                                                        | Export: finding and running pandoc, what each format is given, page numbers on a finished PDF, picture hosts, where `textus export` saves.                                                                                                                                                                                                                                                                                                                                                                                                |
| `crates/eval/`                                                                                                          | The live evaluation of Textus AI, tests only, run on demand and paid ([ai-eval.md](../design/ai-eval.md)): `cargo test -p eval --lib live_eval -- --ignored`. Nothing depends on it.                                                                                                                                                                                                                                                                                                                                                      |
| `crates/aicompat/`                                                                                                      | The providers' APIs, the agent loop and its events, so it can run outside the app; `crates/ai` wraps it.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `plugins/textus-files/`                                                                                                 | Not the plugin system: the iOS document-access Tauri plugin (Swift), compiled only on iOS.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `capabilities/`, `tauri*.conf.json`                                                                                     | Tauri's permissions (`default.json` shared, `desktop.json`, `ios.json`) and configuration per platform.                                                                                                                                                                                                                                                                                                                                                                                                                                   |

`files`, `ai`, `plugins` and `export` don't depend on Tauri
(`scripts/rules/rust-libraries.test.ts` reads `Cargo.lock`) and each builds and tests alone
(`cargo test -p files`). `ai` uses `files`; `plugins` and `export` use
both. What a library needs from the running app it is given at launch as
plain functions (`files::host`, `ai::host`, `plugins::host`), so no
library names another above it. Commands that are about a window itself -
windows, menus, the tray, dialogs, the updater - stay whole in the app:
there is no library under them.

A shape that exists on both sides (`AgentTurn`, `ChatAttachment`,
`StreamEvent`, ...) carries a comment on each side naming the other; change
both together. Desktop-only code is `#[cfg(desktop)]`;
[ios-code-map.md](ios-code-map.md) has the rules.

## Where things meet

`shell/document-view/MilkdownEditor.tsx` (one tab's editor and every AI surface
attached to it) and `shell/App.tsx` (the window) are where everything meets,
and are kept as compositions: each calls hooks and renders components that
live beside it (`document-view/use*.ts`, `app/useWindow*.ts`,
`shell/frame/Sidebar.tsx`, `shell/islands/DocumentIslands.tsx`) or in the feature's own folder
(`panels/ai/margin/useReviewNotes.ts`, `editor/modes/...`). When you add to them,
add a hook or a component the same way - as `WindowBar`,
`useSidePanels` or `useUpdateChecks` are - rather than more code in
the file itself, and keep the hooks' call order.

## The window's Content Security Policy

Every window's page loads under the policy in `src-tauri/tauri.conf.json`
(`app.security.csp`). It keeps the network out of everything a stylesheet
or a document can make the page load - an imported or gallery theme, Custom
CSS, a document's HTML - while the app's own traffic goes through Rust:
the AI providers, the theme gallery, the plugin catalog and the updater all
use `reqwest`, so the page itself never needs a remote origin. A desktop
`npm run tauri dev` loads the Vite page directly, without Tauri's header,
so the dev server sends the same policy (`vite.csp.ts`), and the e2e flows
run under it too. `src/panels/plugins/host/window-csp.test.ts` checks the rules
below.

| Directive     | Allows                                                                                              | Because                                                                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src` | `'self'`                                                                                            | Anything not listed: the app's own files only.                                                                                                       |
| `script-src`  | `'self'`, `'unsafe-inline'`, `'wasm-unsafe-eval'`, `data:`, `blob:`, the plugins' files             | A plugin's page is a `srcdoc` frame, which takes the window's policy on top of its own, so the window allows what `webviewCsp` (`frames.ts`) allows. |
| `style-src`   | `'self'`, `'unsafe-inline'`, `data:`, the plugins' files                                            | Themes and Custom CSS are `<style>` elements, and the editor sets `style=""`. No remote `@import`.                                                   |
| `img-src`     | `'self'`, `data:`, `blob:`, the asset protocol, the plugins' files, `https:`, `http:`               | A document shows its pictures from the web as written. A stylesheet's `url()` picture is one too; CSP can't tell the two apart.                      |
| `font-src`    | `'self'`, `data:`, the asset protocol, the plugins' files                                           | KaTeX's fonts are bundled; an imported theme's fonts are inlined as `data:` (`theme-import.ts`). No web fonts.                                       |
| `media-src`   | `'self'`, `data:`, `blob:`, the asset protocol, the plugins' files                                  | What a plugin's page may play.                                                                                                                       |
| `connect-src` | `'self'`, `ipc:` / `http://ipc.localhost`, `data:`, `blob:`, the asset protocol, the plugins' files | Tauri's IPC, and reading a picture's bytes back for export and copy. No `fetch` to the web.                                                          |
| `worker-src`  | `'self'`, `data:`, `blob:`, the plugins' files                                                      | A plugin's page may start a worker from its own files.                                                                                               |
| `frame-src`   | `'self'`, `https:`                                                                                  | The framed web page on Linux and phones, and a plugin page's frames of the hosts the user granted (`webviewCsp` narrows them per plugin).            |
| `object-src`  | `'none'`                                                                                            | No plugins of the old kind.                                                                                                                          |
| `base-uri`    | `'self'`                                                                                            | A `<base>` can't move where relative URLs go.                                                                                                        |

Each scheme appears twice where it is served: `asset:` and
`textus-plugin:` on macOS, Linux and iOS, `http://asset.localhost` and
`http://textus-plugin.localhost` on Windows. `dangerousDisableAssetCspModification`
stops Tauri adding hashes of the pages' inline `<style>` and `<script>` to
the policy: with a hash in a directive the browser ignores
`'unsafe-inline'`, and themes and plugin frames would stop working.
