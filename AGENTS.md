# Agent guide

We use AI coding assistants on Textus ourselves, and so do some of our
contributors. This file is what we hand them: where things are, and the
few rules that have gone wrong before and must not again. The full rules
are in [CONTRIBUTING.md](CONTRIBUTING.md) and the documents it links; if
this file and they ever disagree, they win - and please tell us.

## Where things are

Textus is a Markdown editor for macOS, Windows, Linux, iPhone, iPad and
Android, built with Tauri 2: a React + TypeScript frontend in `src/` and a
Rust backend in `src-tauri/`.

**This branch (`next/1.5`) rebuilds the app from an empty tree.** The
1.4.11 code, tests, scripts and workflows are in `old/`: not built, not
linted, kept to read and move from. Read
[docs/dev/architecture.md](docs/dev/architecture.md) (layers, interfaces,
checks) and [docs/dev/moves.md](docs/dev/moves.md) (what has come back and
why) before anything else. The rules below that name files under `src/`,
`scripts/` or `docs/dev/` describe 1.4.11 and return as their subjects do.

Before bringing anything back from `old/`: who uses it, is there a simpler
way, where is its test. Read how the old code did it and why (comments,
`git log`, the issue). Add a line to `moves.md`. No user-visible feature
is dropped; ask before leaving one out.

## Rules

- **Branches and pull requests** follow
  [releasing.md](docs/dev/releasing.md#pull-requests-and-commits): work goes
  to `main` from a branch, never pushed directly; plain English commit
  messages; don't merge a pull request yourself unless asked.
- **Run the checks** before you say a change is done: `npm run check:quick`
  while you work (only your files), and `npm run check` before a pull
  request ([CONTRIBUTING.md](CONTRIBUTING.md#before-you-push)).
- **Don't change CI or the test setup to make a check pass**: `.github/`,
  `playwright*.config.ts`, `vite*.config.ts`, `eslint.config.js`,
  `tsconfig*.json`, `scripts/check-*.mjs`, `scripts/rules/`, `e2e/helpers.ts`, or a test's
  expectation. Fix the code; if a check is truly wrong, change it in a pull
  request of its own that says why.
- **Reproduce a bug before fixing it**, in the engine where it was seen,
  and add a test in the lowest layer that catches it; check that it fails
  without the fix ([testing.md](docs/dev/testing.md)).
- **Check native behaviour in the built app** (`npm run tauri build -- --debug`):
  the window bar, title bar and traffic lights, drag regions, full screen,
  the side panels' layout and motion, `Cmd` shortcuts that have a menu
  item, file dialogs, input methods. A browser can't show these. Say in
  the pull request what you ran.
- **Generated files are never edited by hand**: `src/platform/bindings/`
  (`npm run bindings`), `docs/dev/plugins/reference.md`
  (`node scripts/plugin-reference.mjs`). The checks fail while they are
  stale.
- **Drag with pointer events** (`src/ui/drag/pointer-drag.ts`), never HTML drag
  and drop: the window's file drop swallows it.
- **The e2e plugin flows need a textus-plugins checkout** beside the
  repository or at `TEXTUS_PLUGINS_DIR`; without one the catalog is empty
  ([testing.md](docs/dev/testing.md#the-official-plugins)).
- **Keep the code shape** in [code-style.md](docs/dev/code-style.md)
  (file size, hooks a component, pure logic apart from side effects,
  provider differences as data). Make the smallest change that fixes the cause, match the
  surrounding code, and write comments that say why, not what.
- **Startup**: anything first used after a click or a keystroke loads
  through `lazyModule` (`src/platform/lazy/lazy-module.ts`); the startup layer
  imports none of it. A pull request that grows the entry chunk says by how
  much, and why it can't wait.
- **Every user-visible string goes into all ten locale files** in
  `src/platform/i18n/locales/` ([recipes.md](docs/dev/recipes.md#add-a-ui-string)).
- **Shapes shared by Rust and TypeScript** carry a comment on both sides
  naming the other; change both.
- **Interface work** follows [design-language.md](docs/design/design-language.md):
  tokens only (no raw colour, radius or font size in a component), and its
  review checklist (section 17) before a pull request that changes how
  something looks.
- **iOS is the same app in a narrower layout**: gate only what the platform
  can't do, with `#[cfg(desktop)]` and the flags in
  `src/platform/capabilities.ts`, never to hide a feature
  ([ios-code-map.md](docs/dev/ios-code-map.md)).
- **WebView2 can be as old as Chromium 105**: newer CSS goes behind
  `@supports` ([webview-support.md](docs/dev/webview-support.md)).
- **A release note** is a new file under `docs/releases/next/`
  ([its README](docs/releases/next/README.md)), never an edit to
  `docs/releases/X.Y.Z.md`. Documentation and notes are English.

## Safety

- Never commit or print secrets: anything named `*.local`, API keys, tokens,
  `AuthKey_*.p8`, signing keys.
- Never run an installed Textus (`/usr/bin/textus`, `/Applications/Textus.app`)
  for testing, and never point a test build at a real user's data. Run
  `npm run tauri dev` with throwaway data folders (on Linux set
  `XDG_DATA_HOME`, `XDG_CONFIG_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME`
  to a temporary directory; [storage.md](docs/dev/storage.md) lists the
  folders on each platform).
- Never `rm -rf` a path built from a variable; move files to the trash or a
  scratch folder instead. Don't kill processes you didn't start.
- Don't drive the user's desktop (synthetic key presses, focusing windows)
  without being asked.
- The updater: Textus publishes `textus-latest.json`, never `latest.json`
  (that name belongs to old Levis installs). `npm run check` guards this;
  don't work around it.
- Don't change signing, notarization, release or store workflows unless the
  task is about them.
