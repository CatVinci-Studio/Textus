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
