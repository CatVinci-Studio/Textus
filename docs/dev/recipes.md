# Recipes

Step by step, the files a common change touches. Each recipe names a
recent example to read alongside. Where a step is missed, a check usually
says so; the list is here so you don't have to find out that way.

## Add a setting

Example: `autosave` (**Settings › Files › General › Save automatically**).

1. **The field**: add it to the `Settings` interface in
   `src/platform/prefs/settings-types.ts`, with a doc comment saying what it
   means.
2. **Its line of the table**: `src/platform/prefs/settings-table/` holds
   one line per setting, in the file of the page group it belongs to
   (`look.ts`, `edit.ts`, `files.ts`, `ai.ts`, `advanced.ts`). The line is
   the key, the default, and the row: its page and group
   (`page-groups.ts`), its strings, `common` to repeat it on the Common
   page, `when` for the platforms or state that show it. `toggle` is a
   switch, `choice` a list (its choices are also what a stored value is
   checked against), `text` a text field, `derived` a list or switch over
   more than one key, `stored` a setting with no row. The type check fails
   until every key of `Settings` has a line.
3. **A row the table can't describe** (a picker with previews, a status
   from the system): `custom(key, default, "name", …)` in the table, and a
   component under that name in
   `src/panels/settings/sections/custom-rows.tsx`. A stored value that
   needs more than a list to check gets a line in `readSettings`
   (`settings-normalise.ts`). The change reaches every window and
   `settings.json` by itself
   ([storage.md](storage.md#how-the-files-are-written)); Settings search
   reads the rows from the page, so the label is found without more work.
4. **Its label** in all ten locales ([below](#add-a-ui-string)).
5. **Rust**, only if the backend needs it: `read_setting(app, "field")` in
   `src-tauri/src/settings/app.rs` returns the stored JSON value. Settings
   that belong to a folder rather than the user (a plugin's values, the
   folder's conventions) go in its `.textus/settings.json` instead
   (`src/platform/storage/project-settings.ts`).
6. **A test** where the setting changes behaviour, in the layer that
   catches it ([testing.md](testing.md)); `openApp(page, { settings: { … } })`
   seeds it in an e2e flow.

## Add a command: a menu item, a shortcut, a button

Example: **View › Mode › Default** (`view-mode-default`). A command is
written once in each of three tables, by its name; the macOS bar is native,
Windows, Linux and the iPad draw the same menu in HTML, and the phone has
its own.

1. **Its name, title and keys**: a line in
   `src/platform/commands/commands.json`. An item of the menu bar goes in
   `bar`, where the native bar (`src-tauri/src/menu/build.rs`) and the page
   both read it, with an English label; a command no menu shows goes in
   `commands`. A fixed, OS-convention key is its `keys` (only a Mac's bar
   builds it; elsewhere the key router runs the item,
   `src/ui/registry/menu/menu-keys.ts`). A key the document's editor answers
   itself (Bold) is marked `editor`; a key the user can change is `setting`
   (a `ShortcutAction`, `src/platform/prefs/shortcut-defaults.ts`) with its
   `defaultKeys`, and has its row in **Settings › Shortcuts** from that; a
   key no native bar carries (F6) is `pageKeys`. `document` marks one that
   acts on the document, so its key does nothing in a field typed in.
2. **What it does**: a line in `RUNNERS`
   (`src/shell/commands/runners.ts`), given the window's handlers
   (`CommandHandlers`, filled in `src/shell/useWindowWiring.ts`). A name
   ending in `:` is a family's, run with the rest of the id
   (`insert-block:h1`). `runners.test.ts` fails for a command with no
   runner.
3. **When it is there**: a line in `COMMAND_STATE`
   (`src/ui/registry/menu/command-state.ts`) if a platform leaves it out,
   it can be off, or it shows a check mark. The check marks are sent to
   Rust with the others (`set_menu_checks`).
4. **The typed id**: add it to `NativeMenuId`
   (`src/ui/registry/menu/app-menu-model.ts`) if a drawn menu has it, and
   to `buildMobileMenu` if the phone has it. The backend sends a menu item
   to the window in front as `menu-<id>` (`dispatch` in
   `src-tauri/src/menu.rs`); only one that needs more (a window opened for
   it) gets a branch there.
5. **Nothing else**: the menu bridge listens for every command of the table
   (`src/shell/menu/menu-bridge.ts`), the keys are bound from it
   (`src/shell/useGlobalShortcuts.ts`), the command palette lists it, and a
   button runs it by name: `runAppCommand("view-mode-default")`
   (`src/ui/registry/commands.ts`). A right-click item that does the same
   to one thing takes its name from the table (`commandName`).
   `scripts/rules/command-table.test.ts` fails for an action written in the
   menu's or the keys' code instead.
6. **The key table**: `src/shell/key-table.test.ts` lists every shortcut with
   who answers it on each platform (the native menu on macOS; the page's
   key router elsewhere). Add a row; the test fails when two features claim
   one key, or a key the macOS menu takes reaches nothing. Check `Cmd` keys
   in the built app on a Mac.
7. **Strings** for the label in all ten locales, and `e2e/` coverage via
   `emit(page, "menu-<id>")`.

A plugin's command is `registerCommand` in the same registry; the app's own
are kept apart there (`app`), so a plugin lists and runs only plugins'.

## Add a panel

A panel is one registration; where it shows, how it opens and closes and
how it moves are the window's, the same for every panel of a place
(`src/shell/panels.ts` lists them all).

1. **In the sidebar**: an entry in `BUILT_IN` of
   `src/shell/frame/sidebar-tabs.tsx`: its id, name, icon and `Panel`,
   which is given the window's document and folder (`SidebarTabProps`).
   `command` names the command that calls it out; `takesKeyboard` says it
   takes the keyboard when called (Search's box); `offPhone` and
   `phoneWayIn` say what a phone does instead. The rail shows it from
   that. A plugin's is `registerSidebarTab` (`src/ui/registry/sidebar-tabs.ts`).
2. **As a tab among the documents**: an entry in `PAGE_PANELS` of
   `src/shell/tabs/page-panels.tsx` (its id is added to `AppPage`), with
   the `Page` it draws; `showPage` (`tabs/page-tabs.tsx`) brings it up.
3. **Its command**: as any command (above); its runner calls
   `showPanel(id)` or `togglePanel(id)` (`CommandHandlers`).
4. `src/shell/panels.test.ts` lists the panels; `e2e/panels.spec.ts` calls
   each out and puts it away. `scripts/rules/panel-names.test.ts` fails
   for a branch on a panel's name in `src/shell`.

## Add a typing rule

What a typed key makes of the text (a mark closing, a bracket's partner, Enter
in a list) is one row of the typing table, `src/editor/typing/typing-rules.ts`.

1. Find the group: `mark-rules.ts`, `bracket-rules.ts`, `math-rules.ts`,
   `task-rules.ts` for the text itself, `block-rules.ts` for Enter and
   Backspace in a block.
2. Add the rule where its precedence is: rules are asked top to bottom.
   `name`, `on` (`"text"`, `"Enter"`, `"Backspace"`, `"compose"`, `"commit"`,
   `"replacement"`), `when`, `becomes`, and `run`. `run` answers `true` (the
   key is taken), `false` (not this rule's situation) or `LEAVE` (the key is
   none of this group's). A key rule names what is `held` with it.
3. Add its case to `typing/cases/each-rule.ts`: Markdown in, keys, Markdown
   out (`typing-case.ts` says how the keys read). `typing-rules.test.ts` fails
   while a rule has no case it decides.
4. A case with `{ime:…}` in it runs in each engine's order of handing a
   commit over. A rule for a commit waits for the text with
   `afterComposition`: in WebKit it isn't in the document at compositionend.

No new plugin, no new handler: the runner (`typing-plugin.ts`) is the only
one that reads these keys.

## Add a kind of block

A table, a formula, code, a picture, a diagram, raw HTML and what a plugin
draws are each one registration (`src/editor/block-types/block-type.ts`).
The editor reads the registered kinds and knows none by name.

1. Write the parts the kind has, each a list of Milkdown plugins:
   - `markdown`: what reads it out of the text (a remark plugin).
   - `node`: what it is in the document, reading it from the Markdown tree
     and writing it back.
   - `draws`: node views and decorations.
   - `keys`: its own keys and typed shortcuts, asked before the editor's.
   - `takes`: what it takes of a paste or a drop.
2. Call `registerBlockType({ name, ... })`: in `block-types/built-in.ts` for
   a kind of the editor's own, in its own module for one from above the
   editor (`shell/document-view/plugins/plugin-code-blocks.ts`). A module
   that isn't loaded with the window is named to
   `registerBlockTypesLater`.
3. Each part gets the editor's `CoreEnv`: settings, the document's path, and
   `editing(plugin)`, which leaves a plugin out of a read-only preview.
4. Kinds load in the order they registered, a slot at a time: `keys`, then
   `markdown` and `node`, then `draws`, then `takes`.
5. Run `npm run test:roundtrip`: a kind's Markdown must save back byte for
   byte.

`block-type.test.ts` registers a block in the test alone and reads, draws
and saves it: the pattern to copy.

## Mark the text from outside the editor

A highlight, an underline, a badge, a card standing in the text: a layer
(`src/editor/layers/layers.ts`, through `src/editor/api.ts`). The owner says
where each mark is and what it is; the editor draws it.

1. Keep the marks in your own plugin's state as a `Marks`:
   `Marks.of(doc, [textMark(from, to, attrs, spec), blockMark(...),
widgetMark(at, draw, spec)])`, and `marks.map(tr.mapping, tr.doc)` on a
   change you don't rebuild for.
2. Name the layer in that plugin's props:
   `props: { ...drawsLayer("my marks", (state) => key.getState(state)) }`.
3. Read a mark back with `marks.find(from, to, (spec) => ...)`: each has
   `from`, `to` and the `spec` you gave.
4. A change you make for someone is marked with who made it:
   `markChangeSource(tr, AI_CHANGE)`; a new kind of source is one
   `changeSource(name, rank)`.

No `Decoration`, no `decorations` prop outside `src/editor/`:
`scripts/rules/editor-alone.test.ts` fails on one. Nothing under
`src/editor/` may name Textus AI or the plugin system either: what it needs
from them comes in through `extension-points.ts`, `block-types/` or a layer.

## Add a backend command

Example: the draft commands (`src-tauri/src/commands/drafts.rs`,
`drafts` in `src/platform/ipc-files.ts`).

1. **The work**, in the library of its area under `src-tauri/crates/`
   (`files`, `ai`, `plugins`, `export`): a plain function with no Tauri
   type in it, tested there (`cargo test -p files`).

   ```rust
   // crates/files/src/drafts.rs
   pub async fn save_draft_snapshot(tab_id: String, …) -> Result<(), String>
   ```

   What the window sends in place of a Tauri type: its label (a
   `String`) for a window, an `ai::sink::Sink<T>` for a channel, bytes
   for a raw body. An event for the windows goes out through
   `files::host::emit_windows`; the app's own folders are `files::own`;
   background work runs on `files::runtime`. Types it takes or returns
   carry `#[cfg_attr(feature = "specta", derive(specta::Type))]` and a
   comment naming their TypeScript side.

   **The command**, in the app's file of the same area
   (`src-tauri/src/commands/`, `src/ai/`, `src/plugins/`), hands over
   what it was given and gives back the answer, nothing more:

   ```rust
   #[tauri::command]
   #[cfg_attr(test, specta::specta)]
   pub async fn save_draft_snapshot(tab_id: String, …) -> Result<(), String> {
       files::drafts::save_draft_snapshot(tab_id, …).await
   }
   ```

   A command about a window itself (its frame, a menu, a dialog) has no
   library under it: its work stays in the app's module for that.

2. **Register it** in the `invoke_handler` list in
   `src-tauri/src/invoke_handler.rs`: in the shared half if iOS has it, else in the
   second half with `#[cfg(desktop)]` in front. A shared command may only
   read state managed in the shared part of `run()`; state that only
   `desktop_builder` manages aborts the iOS app when the page calls it
   ([ios-code-map.md](ios-code-map.md)). Plugin commands are listed in
   `with_plugin_commands!` (`src-tauri/src/plugins/mod.rs`) instead.
3. **Generate its types**: add it to its group's file in
   `src-tauri/src/bindings/` and run `npm run bindings`, which writes
   `src/platform/bindings/<group>.ts`. `cargo test` fails while they are
   stale.
4. **The wrapper**, in the `src/platform/ipc-*.ts` file of its area: it
   calls the generated function through its group in
   `src/platform/backend.ts`,
   `backend.files.save_draft_snapshot(tabId, path, content)`, type-checked
   against the Rust signature. The groups are `files`, `window`,
   `settings`, `ai`, `plugins`, `export` and `app`; a new binding file is
   added to its group there. A desktop-only command goes through
   `desktopQueryCommand(backend.x.y, fallback, …)` (a fallback on iOS) or
   `desktopActionCommand(backend.x.y, …)` (rejects on iOS); one that calls
   an AI service through `aiCommand(backend.ai.y, …)`. A command that
   answers raw bytes has no generated function: name it in
   `backend-bytes.ts`. No other file names a command
   (`scripts/rules/backend-calls.test.ts`). Callers import the area from
   `platform/ipc.ts`.
5. **The browser stand-in**: under `npm run dev` and in the e2e flows the
   dev shim (`src/shell/dev/tauri-shim.ts`) answers a command it doesn't know
   with `null`. If the frontend needs a real answer there, add a case to
   the shim; a flow can also answer it with `mockInvoke`.
6. **Tests**: Rust unit tests beside the module (inline or in `tests.rs`),
   and the frontend's in the layer that catches its mistake.

## Add a UI string

Every string the user sees is in all ten locale files in
`src/platform/i18n/locales/` (en, zh, zh-Hant, ja, ko, es, fr, de, ru, pt).

1. Add the key to `en.ts` beside the keys of the same feature, not at the
   end of the file. English is the source: its shape is the `Strings` type.
2. Add the same key, translated, at the same place in the nine others.
   `zh-Hant` follows the Taiwan vocabulary; the tone rules are in
   [translating.md](translating.md#tone). If you don't know a language, put
   the English text there and say so in the pull request.
3. The app's and the AI's names come from `src/platform/i18n/names.ts` (`APP_NAME`,
   `AI_NAME`), in a template literal, never written out.
4. A count is a plural object, one entry per plural category of each
   language (`{ one: "{n} file", other: "{n} files" }`); placeholders
   (`{n}`, `{name}`, …) are kept exactly, in every language.
5. Read it as `t.key`, with `t` from `useSettings()` or passed down.
6. `npm test` runs `src/platform/i18n/strings.test.ts`: it fails on a key missing
   from a complete language, a placeholder lost or added, a wrong plural
   form.

If the string names a control the AI should point users to, also check
`src-tauri/crates/ai/src/ui-names/*.txt` and the help guides in `src/shell/help/`:
their tests compare them with the strings.

## Add a plugin API call

Example: `layout.panels()` and `onDidChangePanels` (commit 36709ec9), or
`textus.dates` (pure, in the runtime). The plugin author's view is
[plugins/](plugins/README.md).

1. **The runtime**: add the call to the `textus` object in its part of
   `src/plugins/host/runtime/host-api-*.js`, as `call("namespace.method", …)`
   for anything the app answers, or as code in the frame for a pure helper
   (`runtime/text.js`). An event is `on("eventName")`.
2. **The broker**: a handler named `"namespace.method"` in the
   `src/plugins/host/broker-*.ts` file of its namespace (`layoutHandlers`
   in `broker-layout.ts`, …). It checks its arguments with the helpers
   there; a call that reaches the backend goes through
   `src/platform/ipc-plugins.ts` and a Rust command in
   `src-tauri/crates/plugins/src/` that checks the grant again.
3. **The permission**: add the method to its permission in
   `src/panels/plugins/api-permissions.ts`, the one table the broker and the
   install check both read. An event the window sends goes into
   `PluginEventMap` in `src/panels/plugins/app-bridge.ts` (sent with
   `emitPluginEvent`), and its permission, or `null`, into
   `PLUGIN_EVENT_NEEDS` in `src/panels/plugins/host/broker.ts`.
4. **The types**: declare it in `docs/dev/textus.d.ts`, with a doc comment
   ending in its "From X.Y.Z" version. `textus-types.test.ts` fails while
   the runtime and the declarations differ.
5. **The reference**: run `node scripts/plugin-reference.mjs`, which writes
   `docs/dev/plugins/reference.md` and the AI skill's copy from
   `textus.d.ts`; `plugin-reference.test.ts` fails while they are stale.
6. **Create mode's guide**: name the call in
   `src-tauri/crates/ai/src/skills/plugin.md`; `scripts/rules/plugin-guide.test.ts`
   fails on a call it doesn't name.
7. **The version**: a release that adds calls raises `API_VERSION` in
   `src/panels/plugins/host/runtime/host-core.js`, the version in `textus.d.ts`'s header, and the table in
   `docs/dev/plugins/versions.md` (`plugin-docs-facts.test.ts` holds them
   together).
8. **The browser**: if the call reaches a new backend command, the dev
   shim answers it (`src/shell/dev/plugin-shim-api.ts` for files and the index).
9. **A test**: unit tests for the handler or helper, and an e2e flow with
   a plugin for what crosses the frame (`e2e/plugin-views.spec.ts` has
   examples; [testing.md](testing.md#the-official-plugins)).

## Add an e2e test

1. Decide it needs a browser: focus, menus, dialogs, scrolling, layout,
   the clipboard. What keys and pastes do to the document is an editor
   integration test instead ([testing.md](testing.md#which-layer-a-test-belongs-in)).
2. Put it in `e2e/<feature>.spec.ts`, named for what it shows. Open the
   window with `openApp` (or `openPhone`, or `openWithPlugins` for plugin
   flows) and seed what it needs: settings, `window.__devFs`, mocked
   commands ([the helpers](testing.md#writing-an-e2e-flow)).
3. Drive it as a user would: clicks, keys, `emit` for a menu item. Wait for
   what you assert on with `expect(...)` or `expect.poll(...)`, never a
   fixed pause; `settled` before measuring where something came to rest,
   `release` to stop a reply or a save half way.
   Assert what the user did and got: what is shown, what the document
   holds, that a thing stayed where it was or came beside another. Not a
   number of pixels. Where controls stand is asked once for all of them:
   `expect(await misfits(page)).toEqual([])` (`e2e/fit.ts`) fails on a
   control drawn past the window or on top of another;
   `toBeInViewport()` says a thing is in sight.
4. A drag uses `swallowHtmlDrop` before `openApp` and `dragWithMouse`, so
   it passes only if it works in the app's window.
5. Only if WebKit behaves differently there, add the file to
   `WEBKIT_SPECS` in `playwright.config.ts`. A flow that times frames is
   tagged `@perf` and never runs in CI.
6. Run it until it is stable: `npx playwright test e2e/x.spec.ts
--repeat-each=20 --workers=4`, with `PLAYWRIGHT_PORT` set if another
   copy may be running. Check that it fails without the fix.

## Where platform-specific code goes

- **What a platform can do** is a flag in `src/platform/capabilities.ts`
  (`canUseWindows`, `hasAppMenu`, `canExportPdf`, `hasTextusAi`, …);
  callers read the flag, never the OS. A new flag gets a comment saying
  why the platform differs.
- **Asking `isIOSApp` directly** is allowed only in the files listed in
  `scripts/rules/ios-gates.test.ts`, each with its reason; most needs belong
  in a flag or in the phone layout instead.
- **The phone layout**: `usePhoneLayout()` (`src/ui/controls/usePhoneLayout.ts`) in
  components, and CSS in `src/shell/mobile/styles/`, every selector starting
  with `:root[data-window-chrome="mobile"]`.
- **OS facts** (a Mac's `Cmd`, Windows' window frame) are in
  `src/platform/os.ts` (`modIsMeta`, `isWindowsPlatform`,
  `isLinuxPlatform`).
- **Rust**: `#[cfg(desktop)]` / `#[cfg(mobile)]` for what iOS can't do,
  `#[cfg(target_os = "…")]` for one OS; permissions in
  `src-tauri/capabilities/` (`desktop.json` is desktop only); configuration
  in `tauri.<platform>.conf.json`.
- **Old engines**: CSS newer than Chromium 105 goes behind `@supports`
  for WebView2 ([webview-support.md](webview-support.md)).
- **Input methods on Linux**: WebKitGTK commits a composition as
  `deleteCompositionText` then `insertFromComposition`; keep that in mind
  in `src/editor/keys/`.
- Check it on the platform: CI builds every platform, but windows, dialogs,
  drag and drop, input methods and printing are judged in the built app.
