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

| Interface    | File                                | Fixed in step |
| ------------ | ----------------------------------- | ------------- |
| Editor       | `src/editor/api.ts`                 | 1, 5          |
| Blocks       | `src/editor/blocks/index.ts`        | 3             |
| Typing rules | `src/editor/typing/rules.ts`        | 2             |
| Commands     | `src/shell/commands.ts`             | 4             |
| Panels       | `src/shell/panels.ts`               | 4             |
| Settings     | `src/platform/settings/schema.ts`   | 6             |
| Backend      | `src/platform/backend/` (generated) | 1             |
| Plugin API   | `src/panels/plugins/api/`           | 7             |

Each file is a draft until the first code that needs it moves in.

## Rust

`src-tauri/` is a thin layer: a command calls a library and hands the
result to the window. The libraries are `src-tauri/crates/files`, `ai`,
`plugins` and `export`, none of which depends on Tauri. A crate is created
when its first code moves in.

## Checks

`npm run check` is everything CI runs (`scripts/check.mjs`): format,
layers, types, lint, unit tests, the build, then rustfmt, clippy and the
Rust tests.
